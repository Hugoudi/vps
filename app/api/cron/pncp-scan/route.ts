/**
 * POST /api/cron/pncp-scan
 *
 * Cron diário (07h00 BRT) que:
 *  1. Busca contratações publicadas ontem no PNCP (API pública, sem auth)
 *  2. Filtra por keywords de cada organização
 *  3. Persiste PncpNotification (upsert com @@unique → idempotente)
 *  4. Envia email de alerta para os usuários da organização
 *
 * Autorizado por Bearer CRON_SECRET (igual aos outros crons).
 * Protegido por distributed lock Redis para não duplicar em reinvocações.
 */

import { NextRequest, NextResponse } from "next/server"
import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { Redis } from "@upstash/redis"
import { fetchPncpDelta, fetchPncpOpenProposals, buildNotifications, buildPncpId, PncpContratacao } from "@/lib/pncp"
import { sendPncpDigestAlert, PncpDigestItem } from "@/lib/email"
import { sendFirstOpportunityEmail } from "@/lib/email"
import { logger } from "@/lib/logger"
import { checkCronAuth } from "@/lib/cron-auth"
import { calcScore as calcModalityScore } from "@/lib/modalidades"

export const runtime  = "nodejs"
export const maxDuration = 300   // 5 min (Vercel Pro); ajuste conforme plano

// ─── Distributed lock ────────────────────────────────────────────────────────

const LOCK_KEY = "pncp-scan:lock"
const LOCK_TTL = 290  // segundos — expira antes de nova invocação diária

let redis: Redis | null = null
if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
  redis = new Redis({
    url:   process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
  })
}

async function acquireLock(): Promise<boolean> {
  if (!redis) return true
  const r = await redis.set(LOCK_KEY, "1", { nx: true, ex: LOCK_TTL })
  return r === "OK"
}

async function releaseLock(): Promise<void> {
  if (!redis) return
  await redis.del(LOCK_KEY).catch(() => {})
}

// ─── Score agora usa lib/modalidades.ts (régua relativa por modalidade) ──────

// ─── Handler ─────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  const stats = {
    contratacoes: 0,
    matches:      0,
    inserted:     0,
    emailsSent:   0,
    errors:       [] as string[],
  }

  const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.liciteagora.com.br";

  try {
    // Lock
    if (!(await acquireLock())) {
      return NextResponse.json({ skipped: true, reason: "lock_active" })
    }

    // ── 1. Busca propostas abertas agora (até 90 dias à frente) ──────────────────
    // Usa fetchPncpOpenProposals para pegar TODAS as licitações com disputa ainda
    // aberta — não apenas as publicadas ontem. Complementa com delta de ontem
    // para garantir cobertura mesmo de publicações recentes.
    logger.info("[pncp-scan] buscando propostas abertas")

    // ── 2. Carregar todas as keywords ativas (agrupadas por org) ───────────────
    // Só organizações TRIAL/ACTIVE — SUSPENDED/CANCELLED não recebem emails
    const allKeywords = await prisma.pncpKeyword.findMany({
      where: {
        isActive: true,
        organization: { status: { in: ["TRIAL", "ACTIVE"] } },
      },
      select: { organizationId: true, keyword: true, uf: true, cidade: true },
    })

    if (allKeywords.length === 0) {
      return NextResponse.json({ ok: true, stats, note: "no_keywords" })
    }

    // Map: orgId → { keywords (com filtro uf/cidade por keyword), ufs }
    const orgKeywords = new Map<string, Array<{ keyword: string; uf: string | null; cidade: string | null }>>()
    const orgUfs      = new Map<string, Set<string>>()
    for (const kw of allKeywords) {
      const kwList = orgKeywords.get(kw.organizationId) ?? []
      kwList.push({ keyword: kw.keyword, uf: kw.uf, cidade: kw.cidade })
      orgKeywords.set(kw.organizationId, kwList)

      if (kw.uf) {
        const ufSet = orgUfs.get(kw.organizationId) ?? new Set<string>()
        ufSet.add(kw.uf.toUpperCase())
        orgUfs.set(kw.organizationId, ufSet)
      }
    }

    // ── 3. Busca por UF para cobertura completa ────────────────────────────────
    // Estados pequenos (~<500 registros): varre tudo. Grandes (SP,MG,RJ): até 100 págs.
    // Estados grandes têm ~3000-5000 registros — 100 págs × 50 = 5000 = cobertura total.
    const UFS_GRANDES = new Set(["SP", "MG", "RJ", "RS", "PR", "BA", "GO"])
    const seen = new Set<string>()

    // Coleta todas as UFs únicas das keywords cadastradas
    const allUfs = new Set<string>()
    for (const ufSet of orgUfs.values()) {
      for (const uf of ufSet) allUfs.add(uf)
    }
    const TODAS_UFS = ["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"]
    // Se qualquer keyword não tem filtro de UF, precisa buscar todas as UFs
    // para garantir cobertura completa dessas keywords sem restrição geográfica.
    const hasUnfilteredKeyword = allKeywords.some(kw => !kw.uf)
    const ufsParaBuscar = (hasUnfilteredKeyword || allUfs.size === 0) ? TODAS_UFS : [...allUfs]

    logger.info({ ufs: [...allUfs] }, "[pncp-scan] buscando por UFs")

    const todasContratacoes: PncpContratacao[] = []

    // Processa UFs em lotes de 3 (evita centenas de requisições simultâneas ao PNCP)
    const UF_BATCH = 3
    for (let i = 0; i < ufsParaBuscar.length; i += UF_BATCH) {
      const batch = ufsParaBuscar.slice(i, i + UF_BATCH)
      await Promise.allSettled(
        batch.map(async (uf) => {
          const maxPags = uf && UFS_GRANDES.has(uf) ? 100 : 999
          const [abertas, delta] = await Promise.allSettled([
            fetchPncpOpenProposals(maxPags, uf),
            fetchPncpDelta(
              (() => { const d = new Date(); d.setDate(d.getDate() - 1); return d })(),
              new Date(),
              3,
              undefined,
              uf,
            ),
          ])
          const lista = [
            ...(abertas.status === "fulfilled" ? abertas.value : []),
            ...(delta.status  === "fulfilled" ? delta.value  : []),
          ]
          todasContratacoes.push(...lista)
        })
      )
      // Pausa entre lotes de UF para evitar rate limit
      if (i + UF_BATCH < ufsParaBuscar.length) {
        await new Promise<void>((r) => setTimeout(r, 1000))
      }
    }

    // Deduplica por pncpId
    const contratacoes2: PncpContratacao[] = []
    for (const c of todasContratacoes) {
      const id = buildPncpId(c.orgaoEntidade.cnpj, c.anoCompra, c.sequencialCompra)
      if (seen.has(id)) continue
      seen.add(id)
      contratacoes2.push(c)
    }

    stats.contratacoes = contratacoes2.length
    logger.info({ total: contratacoes2.length }, "[pncp-scan] contratações recebidas")

    if (contratacoes2.length === 0) {
      return NextResponse.json({ ok: true, stats })
    }

    // ── 4. Matching em memória ─────────────────────────────────────────────────
    const notifications = await buildNotifications(contratacoes2, orgKeywords, {
      fetchFiles: false,
    })
    stats.matches = notifications.length
    // matches log removido para reduzir output

    if (notifications.length === 0) {
      return NextResponse.json({ ok: true, stats })
    }

    // ── 4. Persistir notificações (upsert — idempotente) ──────────────────────
    const orgIds = [...new Set(notifications.map((n) => n.organizationId))]

    // Carrega usuários em batch (sem N+1)
    const users = await prisma.user.findMany({
      where: { organizationId: { in: orgIds }, isActive: true },
      select: { id: true, email: true, name: true, organizationId: true },
    })
    const usersByOrg = new Map<string, typeof users>()
    for (const u of users) {
      if (!u.organizationId) continue
      const list = usersByOrg.get(u.organizationId) ?? []
      list.push(u)
      usersByOrg.set(u.organizationId, list)
    }

    // Dias restantes de trial por org — a faixa do digest lembra que o
    // teste acaba (e já leva pro checkout via magic link).
    const trialOrgs = await prisma.organization.findMany({
      where: { id: { in: orgIds }, status: "TRIAL", trialEndsAt: { not: null } },
      select: { id: true, trialEndsAt: true },
    })
    const trialDays = new Map(
      trialOrgs.map((o) => [
        o.id,
        Math.max(0, Math.ceil(((o.trialEndsAt as Date).getTime() - Date.now()) / 86_400_000)),
      ])
    )

    // Acumula matches novos por org para envio de digest único
    const digestByOrg = new Map<string, PncpDigestItem[]>()

    // ── 4b. Filtra para o que é REALMENTE novo antes de escrever ─────────────
    // Antes: um upsert sequencial por match → orgs com keyword ampla geravam
    // 8-15k roundtrips no Neon e o cron morria nos 300s sem nunca chegar nas
    // outras orgs. Agora: 1 query de existentes + createMany em lote.
    const pncpIdsBatch = [...new Set(notifications.map((n) => n.pncpId))]
    const existentes = await prisma.pncpNotification.findMany({
      where: { organizationId: { in: orgIds }, pncpId: { in: pncpIdsBatch } },
      select: { organizationId: true, pncpId: true },
    })
    const existentesSet = new Set(existentes.map((e) => `${e.organizationId}|${e.pncpId}`))
    const totalPorOrg = new Map<string, number>(
      (await prisma.pncpNotification.groupBy({
        by: ["organizationId"],
        where: { organizationId: { in: orgIds } },
        _count: true,
      })).map((g) => [g.organizationId, g._count])
    )

    const novas = notifications.filter((n) => !existentesSet.has(`${n.organizationId}|${n.pncpId}`))

    // Score/tags só do que será escrito
    const rows: Prisma.PncpNotificationCreateManyInput[] = []
    const novasMeta = new Map<string, { n: (typeof notifications)[0]; score: number; tags: string[]; familia: ReturnType<typeof calcModalityScore>["familia"] }>()
    for (const n of novas) {
      const c = n.contratacao
      try {
        const { score, tags, familia } = calcModalityScore({
          valorEstimado:            c.valorTotalEstimado ?? null,
          dataEncerramentoProposta: c.dataEncerramentoProposta ? new Date(c.dataEncerramentoProposta) : null,
          uf:                       n.uf,
          objeto:                   c.objetoCompra ?? "",
          modalidadeCodigo:         c.modalidadeId ?? null,
          modalidade:               c.modalidadeNome ?? null,
          modalidadeNome:           c.modalidadeNome ?? null,
        })
        novasMeta.set(`${n.organizationId}|${n.pncpId}`, { n, score, tags, familia })
        rows.push({
          organizationId: n.organizationId,
          keyword:        n.keyword,
          pncpId:         n.pncpId,
          orgaoNome:      c.orgaoEntidade.razaoSocial ?? "Órgão não informado",
          orgaoCnpj:      c.orgaoEntidade.cnpj,
          objeto:         c.objetoCompra ?? "",
          valorEstimado:  c.valorTotalEstimado ?? null,
          uf:             n.uf,
          cidade:         n.cidade,
          dataPublicacao: new Date(c.dataPublicacaoPncp),
          dataEncerramentoProposta: n.dataEncerramentoProposta,
          urlEdital:      n.urlArquivo,
          pncpUrl:        n.pncpUrl,
          linkSistemaOrigem: c.linkSistemaOrigem ?? null,
          modalidade:      c.modalidadeNome ?? null,
          modalidadeCodigo: c.modalidadeId ?? null,
          modalidadeNome:   c.modalidadeNome ?? null,
          score,
          tags,
        })
      } catch (err) {
        stats.errors.push(`score ${n.pncpId}: ${((err as Error).message || String(err)).slice(0, 200)}`)
      }
    }

    // Insert em lotes de 500 (skipDuplicates cobre corrida com outra execução)
    for (let i = 0; i < rows.length; i += 500) {
      try {
        const res = await prisma.pncpNotification.createMany({
          data: rows.slice(i, i + 500),
          skipDuplicates: true,
        })
        stats.inserted += res.count
      } catch (err) {
        stats.errors.push(`insert lote ${i}: ${((err as Error).message || String(err)).slice(0, 200)}`)
      }
    }

    // Digest + email de primeira oportunidade — só para o que entrou de novo
    for (const { n, score, tags, familia } of novasMeta.values()) {
      const c = n.contratacao
      const tinhaAntes = (totalPorOrg.get(n.organizationId) ?? 0) > 0
      if (!tinhaAntes) {
        const orgUser = (usersByOrg.get(n.organizationId) ?? [])[0];
        if (orgUser) {
          const org = await prisma.organization.findUnique({
            where: { id: n.organizationId },
            select: { onboardingOrgao: true },
          }).catch(() => null);
          try {
            await sendFirstOpportunityEmail({
              to: orgUser.email,
              name: orgUser.name ?? "Usuário",
              orgao: c.orgaoEntidade.razaoSocial ?? org?.onboardingOrgao ?? "Órgão",
              objeto: c.objetoCompra ?? "",
              valor: c.valorTotalEstimado ?? null,
              uf: n.uf,
              pncpUrl: n.pncpUrl,
            });
          } catch (err) {
            stats.errors.push(`first_opp ${n.organizationId}: ${(err as Error).message?.slice(0, 100)}`);
          }
        }
      }

      const list = digestByOrg.get(n.organizationId) ?? []
      list.push({
        keyword:        n.keyword,
        objeto:         c.objetoCompra ?? "",
        orgao:          c.orgaoEntidade.razaoSocial ?? "",
        uf:             n.uf,
        valor:          c.valorTotalEstimado ?? null,
        dataPublicacao: new Date(c.dataPublicacaoPncp),
        pncpUrl:        n.pncpUrl,
        score,
        tags,
        familia,
        modalidadeNome: c.modalidadeNome ?? null,
        linkSistemaOrigem: c.linkSistemaOrigem ?? null,
      })
      digestByOrg.set(n.organizationId, list)
    }

    // ── 6. Enviar UM email digest por org (max 1 email por usuário por execução) ─
    for (const [orgId, digestItemsRaw] of digestByOrg) {
      // Relevância > volume: o digest leva só o melhor do lote. Orgs com
      // radar amplo acumulavam 3k-16k matches — mandar tudo treina o
      // usuário a ignorar o email. Cap 8, piso 3 (radar novo responde
      // mesmo quando nada passa do corte).
      const ordenado = [...digestItemsRaw].sort((a, b) => b.score - a.score)
      const fortes = ordenado.filter((i) => i.score >= 40).slice(0, 8)
      const digestItems = fortes.length >= 3 ? fortes : ordenado.slice(0, 3)

      const orgUsers = usersByOrg.get(orgId) ?? []
      for (const u of orgUsers) {
        // E2: envia email digest
        try {
          const daysLeft = trialDays.get(orgId)
          await sendPncpDigestAlert(u.email, u.name ?? "usuário", digestItems,
            daysLeft != null ? { trialDaysLeft: daysLeft } : undefined)
          stats.emailsSent++
        } catch (err) {
          const digestErrMsg = ((err as Error).message || String(err)).slice(0, 500)
          stats.errors.push(`digest to ${u.email}: ${digestErrMsg}`)
        }

        // E2: envia alerta via Telegram (se usuário tem chatId configurado)
      }
    }

    // Compacta resposta para não estourar limite do cron-job.org (100KB)
    const compactStats = {
      contratacoes: stats.contratacoes,
      matches: stats.matches,
      inserted: stats.inserted,
      emailsSent: stats.emailsSent,
      errors: stats.errors.slice(0, 5), // Limita erros
      hasErrors: stats.errors.length > 0
    }
    logger.info("[pncp-scan] concluído")
    return NextResponse.json({ ok: true, stats: compactStats })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logger.error("[pncp-scan] erro fatal")
    return NextResponse.json({ ok: false, error: msg.slice(0, 500) }, { status: 500 })
  } finally {
    await releaseLock()
  }
}

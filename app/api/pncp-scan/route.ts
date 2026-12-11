/**
 * POST /api/pncp-scan
 *
 * Disparo manual do Scanner PNCP para a organização do usuário.
 * Busca contratações dos últimos N dias no PNCP e salva resultados.
 *
 * Padrão: sem filtro por keyword (traz todas abertas).
 * Opcional no body: { usarKeywords?: boolean } para filtrar.
 *
 * Aceita body opcional: { dias?: number, usarKeywords?: boolean, maxPages?: number, uf?: string, termo?: string, status?: "todos" | "recebendo" | "encerradas" }
 */

import { NextRequest, NextResponse } from "next/server"
import { randomUUID } from "crypto"
import { prisma } from "@/lib/db"
import { requirePermission } from "@/lib/auth"
import { fetchPncpDelta, fetchPncpOpenProposals, buildNotifications } from "@/lib/pncp"
import { logger } from "@/lib/logger"
import { sendPncpDigestAlert, PncpDigestItem, canOrgReceiveEmail } from "@/lib/email"
import { calcFitScore, DEFAULT_FIT_PROFILE, type FitProfile } from "@/lib/fit-score"
import { calcScore as calcModalityScore, classificarModalidade, FAMILIAS_PRIORITARIAS, estiloDaFamilia, type Familia } from "@/lib/modalidades"
import { acquireSlot, releaseSlot } from "@/lib/concurrency"

export const runtime     = "nodejs"
export const maxDuration = 300   // 300s — PNCP pode estar lento, precisa de margem

const PNCP_SCAN_KEY = "pncp-scan"
const PNCP_SCAN_MAX = 20  // máx 20 scans simultâneos — acima disso a API pncp.gov.br throttle

export async function POST(req: NextRequest) {
  const slot = await acquireSlot(PNCP_SCAN_KEY, PNCP_SCAN_MAX)
  if (!slot.ok) {
    return NextResponse.json(
      { error: `Muitas buscas em andamento (${slot.current}/${slot.max}). Tente em instantes.` },
      { status: 429 },
    )
  }
  const startTime = Date.now()
  try {
    return await handlePost(req, startTime)
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e)
    const duration = Date.now() - startTime
    logger.error({ err: msg, durationMs: duration }, "[pncp-scan] erro não capturado no handler")
    return NextResponse.json({ error: `Erro interno: ${msg}` }, { status: 500 })
  } finally {
    await releaseSlot(PNCP_SCAN_KEY)
  }
}

async function handlePost(req: NextRequest, startTime: number) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err
  if (!user.organizationId) {
    return NextResponse.json({ error: "Usuário sem organização" }, { status: 400 })
  }

  const body = await req.json().catch(() => ({} as {
    usarKeywords?: boolean
    maxPages?: number | string
    pagina?: number | string
    uf?: string
    termo?: string
    dataInicial?: string   // YYYY-MM-DD explícito (opcional)
    dataFinal?: string     // YYYY-MM-DD explícito (opcional)
    status?: "todos" | "recebendo" | "encerradas"
  }))
  const usarKeywords = body?.usarKeywords === true
  const ufFiltro     = (body?.uf ?? "").trim().toUpperCase() || null
  const termoFiltro  = (body?.termo ?? "").trim()
  const statusFiltro = body?.status ?? "todos"
  const maxPagesInput = parseInt(String(body?.maxPages ?? ""))
  const maxPages = Math.min(10, Math.max(1, Number.isFinite(maxPagesInput) ? maxPagesInput : 5))
  const paginaInicio = Math.max(1, parseInt(String(body?.pagina ?? "1")) || 1)

  const hoje = new Date()

  // Keywords da organização
  const keywords = await prisma.pncpKeyword.findMany({
    where:  { organizationId: user.organizationId, isActive: true },
    select: { keyword: true, uf: true, cidade: true },
  })
  const kwList = keywords.map((k) => k.keyword)

  // Carrega perfil de fit da organização
  const fitSetting = await prisma.appSettings.findFirst({
    where: { key: "fit_profile", organizationId: user.organizationId },
  })
  const fitProfile: FitProfile = fitSetting
    ? (JSON.parse(fitSetting.value) as FitProfile)
    : DEFAULT_FIT_PROFILE

  // Flags de filtros ativos
  const temKeywords = usarKeywords && kwList.length > 0
  const temTermo    = termoFiltro.length >= 2
  const temUF       = !!ufFiltro
  const temDatas    = !!(body?.dataInicial && body?.dataFinal)
  const buscarTodasAbertas = !usarKeywords // Quando usarKeywords=false, busca todas as licitações abertas

  // Requer ao menos um filtro, OU explicitamente buscar todas as abertas
  if (!temKeywords && !temTermo && !temUF && !temDatas && !buscarTodasAbertas) {
    return NextResponse.json(
      { error: "Informe ao menos uma keyword cadastrada, UF, intervalo de datas, ou desative 'usarKeywords' para buscar todas as licitações abertas." },
      { status: 400 },
    )
  }

  const modo = temKeywords || temTermo ? "filtrado" : "todas"

  // Janela de datas: explícita > calculada por contexto
  let janelaInicio: Date
  let janelaFim: Date
  if (temDatas) {
    janelaInicio = new Date(`${body.dataInicial}T00:00:00`)
    janelaFim    = new Date(`${body.dataFinal}T23:59:59`)
  } else {
    // 90 dias passados + 90 dias futuros — cobre publicações recentes e disputas futuras
    janelaInicio = new Date(hoje); janelaInicio.setDate(janelaInicio.getDate() - 90)
    janelaFim    = new Date(hoje); janelaFim.setDate(janelaFim.getDate() + 90)
  }

  // Lista de termos para q= server-side (keywords da org + termo livre da busca)
  const termosServidor: string[] = []
  if (temKeywords) termosServidor.push(...kwList)
  if (temTermo && !termosServidor.some((t) => t.toLowerCase() === termoFiltro.toLowerCase())) {
    termosServidor.push(termoFiltro)
  }

  const MODALIDADES_PNCP = [1, 2, 3, 4, 5, 6, 7, 8, 9]
  const effectiveMaxPages = maxPages
  const usarStride = false

  logger.info(
    { orgId: user.organizationId, maxPages, uf: ufFiltro, temKeywords, temTermo, temUF, temDatas, de: janelaInicio.toISOString().slice(0, 10), ate: janelaFim.toISOString().slice(0, 10) },
    "[pncp-scan-manual] iniciando",
  )

  let contratacoes: Awaited<ReturnType<typeof fetchPncpDelta>> = []
  let totalSampled = 0
  try {
    if (termosServidor.length > 0) {
      // q= não é suportado de forma confiável pelo endpoint /publicacao do PNCP.
      // Usa a mesma estratégia do cron: busca sem q= e filtra localmente via buildNotifications + termoFiltro.
      if (temUF) {
        // UF + keywords/termo: proposta endpoint é mais completo (sem q=), filtragem local
        contratacoes = await fetchPncpOpenProposals(effectiveMaxPages, ufFiltro!, 90, paginaInicio)
      } else {
        // Só keywords/termo, sem UF: usa /proposta sem UF (igual ao cron) — mais confiável que /publicacao
        contratacoes = await fetchPncpOpenProposals(effectiveMaxPages, undefined, 90, paginaInicio)
      }
      totalSampled = contratacoes.length
    } else if (temUF) {
      // Só UF (sem keywords/termo): proposta endpoint filtra por estado
      contratacoes = await fetchPncpOpenProposals(maxPages, ufFiltro ?? undefined, 90, paginaInicio)
      totalSampled = contratacoes.length
    } else {
      // Fallback (só datas): usa /proposta — mais confiável e retorna propostas abertas ativamente
      contratacoes = await fetchPncpOpenProposals(effectiveMaxPages, ufFiltro ?? undefined, 90, paginaInicio)
      totalSampled = contratacoes.length
    }

    let aposUf = contratacoes.length
    if (ufFiltro) {
      // Mantém por segurança o filtro local também
      contratacoes = contratacoes.filter((c) => {
        const uf = (c.unidadeOrgao?.ufSigla ?? c.orgaoEntidade.ufSigla ?? "").toUpperCase()
        return uf === ufFiltro
      })
      aposUf = contratacoes.length
    }

    let aposTermo = contratacoes.length
    if (termoFiltro) {
      // Normaliza acento e split em tokens (OR entre tokens)
      const normalize = (s: string) =>
        s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      const tokens = termoFiltro.split(/[\s,;]+/).map(normalize).filter((t: string) => t.length >= 2)
      const normalizedFull = normalize(termoFiltro)
      contratacoes = contratacoes.filter((c) => {
        const obj = normalize(c.objetoCompra ?? "")
        const kw  = normalize(c.palavrasChave ?? "")
        // Primeiro tenta match completo, depois match por qualquer token
        return (
          obj.includes(normalizedFull) ||
          kw.includes(normalizedFull) ||
          tokens.some((t: string) => obj.includes(t) || kw.includes(t))
        )
      })
      aposTermo = contratacoes.length
    }

    // Filtro de status: "recebendo" = só abertas, "encerradas" = só fechadas, "todos" = sem filtro
    const agora = new Date()
    let aposStatus = contratacoes.length
    if (statusFiltro === "recebendo") {
      contratacoes = contratacoes.filter((c) => {
        if (!c.dataEncerramentoProposta) return true
        const d = new Date(c.dataEncerramentoProposta)
        if (Number.isNaN(d.getTime())) return true
        return d >= agora
      })
    } else if (statusFiltro === "encerradas") {
      contratacoes = contratacoes.filter((c) => {
        if (!c.dataEncerramentoProposta) return false
        const d = new Date(c.dataEncerramentoProposta)
        if (Number.isNaN(d.getTime())) return false
        return d < agora
      })
    }
    // "todos" → mantém tudo sem filtrar por data
    aposStatus = contratacoes.length
    logger.info(
      { orgId: user.organizationId, totalPublicadas: totalSampled, aposUf, aposTermo, aposStatus, final: contratacoes.length, uf: ufFiltro },
      "[pncp-scan-manual] contratações após filtros",
    )
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e)
    const duration = Date.now() - startTime
    logger.error({ err: msg, durationMs: duration }, "[pncp-scan-manual] erro ao buscar PNCP")
    // Diferencia timeout de outros erros
    const isTimeout = msg.toLowerCase().includes("timeout") || msg.toLowerCase().includes("abort") || duration > 50000
    const errorMessage = isTimeout 
      ? "Tempo limite excedido. A API do PNCP está lenta. Tente com filtros mais específicos (UF, termo) ou tente novamente em instantes."
      : "Erro ao acessar a API do PNCP. O serviço pode estar temporariamente indisponível."
    return NextResponse.json(
      { error: errorMessage, details: msg, durationMs: duration },
      { status: 502 },
    )
  }

  if (contratacoes.length === 0) {
    const modoUFOnly0 = !termosServidor.length && temUF && !temDatas
    return NextResponse.json({ ok: true, found: 0, inserted: 0, contratacoes: 0, abertas: 0, sampled: totalSampled, temMais: modoUFOnly0 && totalSampled > 0 && totalSampled >= maxPages * 50, proximaPagina: paginaInicio + maxPages, paginaAtual: paginaInicio })
  }

  // Ordena por data de publicação desc (hoje > ontem > anteontem...) antes de salvar
  contratacoes.sort((a, b) => {
    const da = a.dataPublicacaoPncp ? new Date(a.dataPublicacaoPncp).getTime() : 0
    const db = b.dataPublicacaoPncp ? new Date(b.dataPublicacaoPncp).getTime() : 0
    return db - da
  })

  // Matching — respeita uf/cidade cadastrados em cada keyword
  const orgKeywords = new Map([[user.organizationId, usarKeywords ? keywords : []]])
  logger.info({ usarKeywords, kwListLength: kwList.length, orgKeywordsSize: orgKeywords.size }, "[pncp-scan-manual] antes do buildNotifications")
  
  const matches = await buildNotifications(contratacoes, orgKeywords, { fetchFiles: false })
  
  logger.info({ matchesLength: matches.length, contratacoesLength: contratacoes.length }, "[pncp-scan-manual] depois do buildNotifications")

  if (matches.length === 0) {
    // Log detalhado do primeiro item para debug
    if (contratacoes.length > 0) {
      const first = contratacoes[0]
      logger.info({ 
        firstItem: {
          cnpj: first.orgaoEntidade?.cnpj,
          razaoSocial: first.orgaoEntidade?.razaoSocial,
          objeto: first.objetoCompra?.substring(0, 50),
          ano: first.anoCompra,
          seq: first.sequencialCompra,
        }
      }, "[pncp-scan-manual] exemplo de contratacao")
    }
    return NextResponse.json({
      ok: true,
      found: 0,
      inserted: 0,
      contratacoes: contratacoes.length,
      sampled: totalSampled,
      strided: usarStride,
      temMais: totalSampled > 0 && totalSampled >= maxPages * 50,
      paginaAtual: paginaInicio,
      proximaPagina: paginaInicio + maxPages,
    })
  }

  // Persistir (upsert — idempotente pelo @@unique organizationId+pncpId)
  const candidateIds = Array.from(new Set(matches.map((m) => m.pncpId)))
  const existing = await prisma.pncpNotification.findMany({
    where: {
      organizationId: user.organizationId,
      pncpId: { in: candidateIds },
    },
    select: { id: true, pncpId: true },
  })
  const existingSet = new Set(existing.map((x) => x.pncpId))
  const existentesIds = existing.map((x) => x.id)

  // Atualizar updatedAt dos registros já existentes para eles subirem ao topo
  if (existentesIds.length > 0) {
    await prisma.pncpNotification.updateMany({
      where: { id: { in: existentesIds } },
      data:  {}, // updatedAt atualiza automaticamente via @updatedAt
    })
  }

  const novos = matches.filter((m) => !existingSet.has(m.pncpId))

  if (novos.length > 0) {
    await prisma.pncpNotification.createMany({
      data: novos.map((m) => {
        const textoCompleto = [
          m.contratacao.objetoCompra ?? "",
          m.contratacao.palavrasChave ?? "",
          m.contratacao.catmat ?? "",
          m.contratacao.catserv ?? "",
        ].join(" ")
        const fit = calcFitScore({
          objeto:        textoCompleto,
          uf:            m.uf,
          valorEstimado: m.contratacao.valorTotalEstimado ?? null,
          modalidade:    m.contratacao.modalidadeNome ?? null,
          modoDisputa:   null,
        }, fitProfile)
        const modalityScore = calcModalityScore({
          valorEstimado:            m.contratacao.valorTotalEstimado ?? null,
          dataEncerramentoProposta: m.dataEncerramentoProposta,
          uf:                       m.uf,
          objeto:                   m.contratacao.objetoCompra,
          modalidadeCodigo:         m.contratacao.modalidadeId ?? null,
          modalidade:               m.contratacao.modalidadeNome ?? null,
          modalidadeNome:           m.contratacao.modalidadeNome ?? null,
        })
        return {
          id:             randomUUID(),
          organizationId: m.organizationId,
          keyword:        m.keyword,
          pncpId:         m.pncpId,
          orgaoNome:      m.contratacao.orgaoEntidade.razaoSocial,
          orgaoCnpj:      m.contratacao.orgaoEntidade.cnpj,
          objeto:         m.contratacao.objetoCompra,
          valorEstimado:  m.contratacao.valorTotalEstimado ?? null,
          uf:             m.uf,
          cidade:         m.cidade ?? null,
          dataPublicacao: new Date(m.contratacao.dataPublicacaoPncp),
          dataEncerramentoProposta: m.dataEncerramentoProposta,
          urlEdital:      m.urlArquivo,
          pncpUrl:        m.pncpUrl,
          linkSistemaOrigem: m.contratacao.linkSistemaOrigem ?? null,
          modalidade:     m.contratacao.modalidadeNome ?? null,
          modalidadeCodigo: m.contratacao.modalidadeId ?? null,
          modalidadeNome:   m.contratacao.modalidadeNome ?? null,
          score:          modalityScore.score,
          tags:           modalityScore.tags,
        }
      }),
      skipDuplicates: true,
    })

    // Tracking de funil: primeira oportunidade encontrada
    if (novos.length > 0 && user.organizationId) {
      const { trackFirstOpportunityFound } = await import("@/lib/funnel-db");
      trackFirstOpportunityFound(user.organizationId, novos.length).catch(() => {});
    }

    // ── Notificar todos os usuários da org por email (digest) ──────────────
    // Só envia se a org estiver TRIAL ou ACTIVE (SUSPENDED/CANCELLED não recebe)
    const orgInfo = await prisma.organization.findFirst({
      where:  { id: user.organizationId },
      select: { status: true, trialEndsAt: true },
    })
    if (!orgInfo || !canOrgReceiveEmail(orgInfo.status)) {
      logger.info({ orgId: user.organizationId, status: orgInfo?.status }, "[pncp-scan-manual] org não recebe email (status)")
    } else {
    const orgUsers = await prisma.user.findMany({
      where:  { organizationId: user.organizationId },
      select: { email: true, name: true },
    })
    const digestItems: PncpDigestItem[] = novos.map((m) => {
      const ms = calcModalityScore({
        valorEstimado:            m.contratacao.valorTotalEstimado ?? null,
        dataEncerramentoProposta: m.dataEncerramentoProposta,
        uf:                       m.uf,
        objeto:                   m.contratacao.objetoCompra,
        modalidadeCodigo:         m.contratacao.modalidadeId ?? null,
        modalidade:               m.contratacao.modalidadeNome ?? null,
        modalidadeNome:           m.contratacao.modalidadeNome ?? null,
      })
      return {
        keyword:        m.keyword ?? "",
        objeto:         m.contratacao.objetoCompra ?? "",
        orgao:          m.contratacao.orgaoEntidade.razaoSocial ?? "",
        uf:             m.uf ?? null,
        valor:          m.contratacao.valorTotalEstimado ?? null,
        dataPublicacao: new Date(m.contratacao.dataPublicacaoPncp),
        pncpUrl:        m.pncpUrl,
        score:          ms.score,
        tags:           ms.tags,
        familia:        ms.familia,
        modalidadeNome: m.contratacao.modalidadeNome ?? null,
      }
    })
    const trialDaysLeft = orgInfo.status === "TRIAL" && orgInfo.trialEndsAt
      ? Math.max(0, Math.ceil((orgInfo.trialEndsAt.getTime() - Date.now()) / 86_400_000))
      : undefined
    const emailPromises = orgUsers.map((u) =>
      sendPncpDigestAlert(u.email, u.name ?? "usuário", digestItems,
        trialDaysLeft != null ? { trialDaysLeft } : undefined).catch((e) =>
        logger.warn({ err: e, email: u.email }, "[pncp-scan-manual] falha ao enviar digest"),
      ),
    )
    // Fire-and-forget — não bloqueia a resposta ao usuário
    Promise.allSettled(emailPromises).catch(() => null)

    // Tracking: primeira notificação enviada
    if (user.organizationId) {
      const { trackFirstNotificationSent } = await import("@/lib/funnel-db");
      trackFirstNotificationSent(user.organizationId).catch(() => {});
    }
    } // fim do else (org pode receber email)
  }

  const inserted = novos.length

  const repetidas = Math.max(0, matches.length - inserted)

  logger.info(
    { orgId: user.organizationId, sampled: totalSampled, contratacoes: contratacoes.length, found: matches.length, inserted, repetidas, strided: usarStride },
    "[pncp-scan-manual] concluído",
  )

  const proximaPagina = paginaInicio + maxPages
  // Paginação só faz sentido no modo UF-only (proposta endpoint).
  // Keyword/termo/datas = busca única com janela ampla — não paginar.
  const modoUFOnly = !termosServidor.length && temUF && !temDatas
  const temMais = modoUFOnly && totalSampled > 0 && totalSampled >= maxPages * 50

  return NextResponse.json({
    ok:           true,
    contratacoes: contratacoes.length,
    sampled:      totalSampled,
    strided:      usarStride,
    found:        matches.length,
    inserted,
    repetidas,
    mode:         modo === "filtrado" ? "filtered" : "all",
    keywords:     kwList.length,
    usingKeywords: usarKeywords,
    paginaAtual:  paginaInicio,
    proximaPagina,
    temMais,
  })
}

/**
 * POST /api/cron/portais-scan
 *
 * Cron que dispara o scraping nos portais cadastrados (BLL, Licitanet, Betha).
 *
 * Fluxo:
 *  1. Carrega all PortalScraperConfig ativos
 *  2. Carrega keywords ativas por organização
 *  3. Para cada portal, usa o scraper correspondente
 *     (HTTP direto com fallback para Playwright worker via SCRAPER_WORKER_URL)
 *  4. Upsert dos resultados em PortalAlerta (@@unique → idempotente)
 *  5. Atualiza lastScrapedAt / lastError no portal
 *
 * Autorizado por Bearer CRON_SECRET.
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { getScraper } from "@/lib/scrapers"
import { logger } from "@/lib/logger"
import type { ScraperKeyword, ScraperPortal } from "@/lib/scrapers"
import { checkCronAuth } from "@/lib/cron-auth"
import { orgsEligibleForEmail } from "@/lib/email-gate"

export const runtime = "nodejs"
export const maxDuration = 300  // 5 min

// ─── Handler ─────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  const TIME_LIMIT_MS = 25_000;
  const startTime = Date.now();

  try {
    const workerUrl = process.env.SCRAPER_WORKER_URL ?? null

    const stats = {
      portais: 0,
      orgs: 0,
      licitacoes: 0,
      inserted: 0,
      errors: [] as string[],
    }

    // ── 1. Portais ativos ────────────────────────────────────────────────────────
    const portais = await prisma.portalScraperConfig.findMany({
      where: { isActive: true },
    })

    stats.portais = portais.length
    // Log de portais removido para reduzir output

    if (portais.length === 0) {
      return NextResponse.json({ ok: true, stats, note: "no_active_portais" })
    }

    // ── 2. Orgs elegíveis (TRIAL/ACTIVE) + keywords ──────────────────────────────
    // Apenas orgs ativas/trial recebem alertas — SUSPENDED/CANCELLED são silenciadas
    const orgs = await orgsEligibleForEmail({ includeKeywords: true })

    const orgsComKeywords = orgs.filter((o) => o.pncpKeyword.length > 0)
    stats.orgs = orgsComKeywords.length
    // Log de orgs removido para reduzir output

    if (orgsComKeywords.length === 0) {
      return NextResponse.json({ ok: true, stats, note: "no_keywords" })
    }

    // ── 3. Scraping por portal ────────────────────────────────────────────────────
    for (const portal of portais) {
      if (Date.now() - startTime > TIME_LIMIT_MS) {
        stats.errors.push("Time limit reached, remaining portais skipped")
        break
      }
      const scraper = getScraper(portal.plataforma)
      if (!scraper) {
        logger.warn({ plataforma: portal.plataforma }, "[portais-scan] scraper não encontrado para plataforma")
        await prisma.portalScraperConfig.update({
          where: { id: portal.id },
          data: {
            lastError: `Plataforma não suportada: ${portal.plataforma}`,
            lastScrapedAt: new Date(),
          },
        })
        stats.errors.push(`Portal ${portal.nome}: plataforma não suportada`)
        continue
      }

      const scraperPortal: ScraperPortal = {
        id: portal.id,
        plataforma: portal.plataforma,
        nome: portal.nome,
        baseUrl: portal.baseUrl,
        municipio: portal.municipio,
        uf: portal.uf,
      }

      for (const org of orgsComKeywords) {
        const keywords: ScraperKeyword[] = org.pncpKeyword.map((kw: { keyword: string; uf: string; valorMaximo: number | null }) => ({
          keyword: kw.keyword,
          uf: kw.uf,
          valorMaximo: kw.valorMaximo ?? undefined,
        }))

        try {
          const result = await scraper.scrape(scraperPortal, keywords, workerUrl ?? undefined)

          stats.licitacoes += result.licitacoes.length

          // ── 4. Criar PortalAlerta (idempotente por constraint única) ───────────
          for (const lic of result.licitacoes) {
            try {
              await prisma.portalAlerta.create({
                data: {
                  organizationId: org.id,
                  portalId: portal.id,
                  portalExternalId: lic.portalExternalId,
                  keyword: lic.matchedKeyword,
                  orgaoNome: lic.orgaoNome,
                  objeto: lic.objeto,
                  modalidade: lic.modalidade,
                  valorEstimado: lic.valorEstimado,
                  dataPublicacao: lic.dataPublicacao ? new Date(lic.dataPublicacao) : null,
                  dataEncerramentoProposta: lic.dataEncerramentoProposta
                    ? new Date(lic.dataEncerramentoProposta)
                    : null,
                  urlEdital: lic.urlEdital,
                  urlPortal: lic.urlPortal,
                  score: lic.score,
                  tags: lic.tags,
                  itens: lic.itens ?? undefined,
                },
              })
              stats.inserted++
            } catch (e) {
              // Único por constraint → erro silencioso (já existe)
              const msg = e instanceof Error ? e.message : String(e)
              if (!msg.includes("Unique constraint")) {
                logger.error({ err: e, portalId: portal.id, orgId: org.id }, "[portais-scan] erro ao criar alerta")
              }
            }
          }

          // ── 5. Registrar sucesso no portal ──────────────────────────────────────
          await prisma.portalScraperConfig.update({
            where: { id: portal.id },
            data: {
              lastScrapedAt: new Date(),
              lastError: null,
            },
          })
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          logger.error(
            { err, portal: portal.nome, org: org.slug },
            "[portais-scan] erro no scraping"
          )
          stats.errors.push(`Portal ${portal.nome} / Org ${org.slug}: ${msg.slice(0, 500)}`)

          await prisma.portalScraperConfig.update({
            where: { id: portal.id },
            data: {
              lastError: msg.slice(0, 500),
              lastScrapedAt: new Date(),
            },
          })
        }
      }
    }

    // Compacta para não estourar limite do cron-job.org (100KB)
    const compactStats = {
      portais: stats.portais,
      orgs: stats.orgs,
      licitacoes: stats.licitacoes,
      inserted: stats.inserted,
      errors: stats.errors.slice(0, 5),
      hasErrors: stats.errors.length > 0
    }
    logger.info("[portais-scan] finalizado")
    return NextResponse.json({ ok: true, stats: compactStats })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logger.error("[portais-scan] erro fatal")
    return NextResponse.json({ ok: false, error: msg.slice(0, 500) }, { status: 500 })
  }
}

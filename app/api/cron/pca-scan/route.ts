/**
 * POST /api/cron/pca-scan
 *
 * Cron diário que:
 *  1. Para cada organização, identifica os órgãos que já geraram alertas (top 8 por freq.)
 *  2. Para cada órgão (CNPJ), busca o PCA do ano corrente via API pública do PNCP
 *  3. Filtra itens cujo descricao contém alguma keyword monitorada
 *  4. Persiste em PcaMatch (upsert)
 *
 * Autorizado pelo mesmo CRON_SECRET dos outros crons.
 * Base: https://pncp.gov.br/api/pncp/v1/orgaos/{cnpj}/pca/{ano}/consolidado/unidades
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { fetchPcaUnits, fetchPcaItems, matchPcaItems, buildPcaUrl } from "@/lib/pncp"
import { checkCronAuth } from "@/lib/cron-auth"

export const runtime = "nodejs"
export const maxDuration = 300

// Máximo de órgãos por organização a escanear em um run
const MAX_ORGANS_PER_ORG = 8
// Máximo de unidades do PCA a processar por órgão
const MAX_UNITS_PER_ORGAN = 20

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  try {
    const ano = new Date().getFullYear()
    const results: Record<string, { organsScanned: number; matchesUpserted: number }> = {}

    // Carrega todas as organizações com keywords ativas
    const orgs = await prisma.organization.findMany({
      select: { id: true },
      where: { pncpKeyword: { some: { isActive: true } } },
    })

    for (const org of orgs) {
      try {
        // Keywords ativas desta org
        const kws = await prisma.pncpKeyword.findMany({
          where: { organizationId: org.id, isActive: true },
          select: { keyword: true },
        })
        if (!kws.length) continue
        const keywords = kws.map((k) => k.keyword)

        // Órgãos que mais geraram alertas para esta org (últimos 180 dias)
        const since = new Date(Date.now() - 180 * 86_400_000)
        const topOrgans = await prisma.pncpNotification.groupBy({
          by: ["orgaoCnpj", "orgaoNome"],
          where: { organizationId: org.id, createdAt: { gte: since } },
          _count: { orgaoCnpj: true },
          orderBy: { _count: { orgaoCnpj: "desc" } },
          take: MAX_ORGANS_PER_ORG,
        })

        // Fallback: se não há notificações, usa órgãos do cache de contratos
        // Busca pelo CNPJ da empresa (org.cnpj) para encontrar órgãos que contrataram
        let organsToScan = topOrgans
        if (!topOrgans.length) {
          // Busca CNPJ da organização
          const orgData = await prisma.organization.findUnique({
            where: { id: org.id },
            select: { cnpj: true },
          })
          const orgCnpj = orgData?.cnpj?.replace(/\D/g, "") || null

          const cachedOrgans = await prisma.pncpContratoCache.findMany({
            where: orgCnpj
              ? { cnpjFornecedor: orgCnpj }
              : { cnpjFornecedor: { not: null } },
            select: { cnpjOrgao: true, nomeOrgao: true },
            distinct: ["cnpjOrgao"],
            take: MAX_ORGANS_PER_ORG,
          })
          organsToScan = cachedOrgans
            .filter((c) => c.cnpjOrgao)
            .map((c) => ({
              orgaoCnpj: c.cnpjOrgao!,
              orgaoNome: c.nomeOrgao ?? "",
              _count: { orgaoCnpj: 0 },
            })) as any
        }

        if (!organsToScan.length) continue

        let organsScanned = 0
        let matchesUpserted = 0

        for (const organ of organsToScan) {
          const { orgaoCnpj, orgaoNome } = organ

          // Busca unidades do PCA deste órgão
          const units = await fetchPcaUnits(orgaoCnpj, ano, 2) // até 2 páginas = 100 unidades
          const unitsToProcess = units.slice(0, MAX_UNITS_PER_ORGAN)

          for (const unit of unitsToProcess) {
            // Busca itens com até 2 páginas (100 itens por unidade)
            const items = await fetchPcaItems(orgaoCnpj, ano, unit.sequencialPca, 2)
            const matched = matchPcaItems(items, keywords)

            for (const { item, keyword } of matched) {
              await prisma.pcaMatch.upsert({
                where: {
                  organizationId_orgaoCnpj_sequencialPca_numeroItem: {
                    organizationId: org.id,
                    orgaoCnpj,
                    sequencialPca: item.sequencialPca,
                    numeroItem: item.numeroItem,
                  },
                },
                create: {
                  organizationId: org.id,
                  orgaoCnpj,
                  orgaoNome,
                  sequencialPca: item.sequencialPca,
                  numeroItem: item.numeroItem,
                  descricao: item.descricao,
                  valorTotal: item.valorTotal,
                  categoriaItem: item.categoriaItemPcaNome ?? null,
                  dataDesejada: item.dataDesejada ?? null,
                  matchedKeyword: keyword,
                  pncpOrgaoUrl: buildPcaUrl(orgaoCnpj, ano),
                },
                update: {
                  descricao: item.descricao,
                  valorTotal: item.valorTotal,
                  categoriaItem: item.categoriaItemPcaNome ?? null,
                  dataDesejada: item.dataDesejada ?? null,
                  matchedKeyword: keyword,
                },
              })
              matchesUpserted++
            }
          }

          organsScanned++
        }

        results[org.id] = { organsScanned, matchesUpserted }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        console.error(`[pca-scan] org error: ${msg.slice(0, 200)}`)
      }
    }

    // Compacta para não estourar limite do cron-job.org (100KB)
    const orgsCount = Object.keys(results).length
    const totalMatches = Object.values(results).reduce((sum, r: any) => sum + (r.matchesUpserted || 0), 0)
    return NextResponse.json({ ok: true, ano, orgs: orgsCount, matches: totalMatches })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error("[pca-scan] erro fatal")
    return NextResponse.json({ ok: false, error: msg.slice(0, 500) }, { status: 500 })
  }
}

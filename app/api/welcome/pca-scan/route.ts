/**
 * GET /api/welcome/pca-scan
 *
 * Busca PCA (Plano de Contratações Anuais) on-the-fly para o welcome.
 * Usa os órgãos do cache de contratos da empresa + keywords do CNAE.
 * Persiste matches em PcaMatch para futuras consultas.
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { getCurrentUser } from "@/lib/auth"
import { fetchPcaUnits, fetchPcaItems, matchPcaItems, buildPcaUrl } from "@/lib/pncp"

export const runtime = "nodejs"
export const maxDuration = 120

const MAX_ORGANS = 8
const MAX_UNITS_PER_ORGAN = 10

export async function GET(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user?.organizationId) {
    return NextResponse.json({ matches: [], error: "Sem organização" })
  }

  const orgId = user.organizationId
  const ano = new Date().getFullYear()

  // CNPJ da empresa
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { cnpj: true },
  })
  const orgCnpj = org?.cnpj?.replace(/\D/g, "") || null

  // Keywords ativas
  const kws = await prisma.pncpKeyword.findMany({
    where: { organizationId: orgId, isActive: true },
    select: { keyword: true },
  })
  const keywords = kws.map((k) => k.keyword)
  if (keywords.length === 0) {
    return NextResponse.json({ matches: [], reason: "no_keywords" })
  }

  // Cache-first: matches recentes (cron diário ou scan anterior) respondem
  // instantaneamente, sem depender do PNCP no momento do onboarding.
  const cached = await prisma.pcaMatch.findMany({
    where: {
      organizationId: orgId,
      updatedAt: { gte: new Date(Date.now() - 48 * 60 * 60 * 1000) },
    },
    orderBy: { valorTotal: "desc" },
    take: 20,
  })
  if (cached.length > 0) {
    return NextResponse.json({
      matches: cached,
      totalEncontrado: cached.length,
      organsScanned: 0,
      cached: true,
    })
  }

  // Org nova (sem scan próprio ainda): hidrata do pool global de PCA —
  // itens que bateram nas keywords desta org, coletados por outros scans.
  // Os upserts os tornam "dela": próximo acesso já cai no cache acima.
  const kwOr: any[] = [{ matchedKeyword: { in: keywords } }]
  for (const k of keywords.slice(0, 15)) {
    kwOr.push({ descricao: { contains: k, mode: "insensitive" as const } })
  }
  const globalRows = await prisma.pcaMatch.findMany({
    where: { OR: kwOr },
    orderBy: { valorTotal: "desc" },
    take: 60,
  })
  const seenKeys = new Set<string>()
  const novos: typeof globalRows = []
  for (const r of globalRows) {
    const k = `${r.orgaoCnpj}|${r.sequencialPca}|${r.numeroItem}`
    if (seenKeys.has(k)) continue
    seenKeys.add(k)
    novos.push(r)
    if (novos.length >= 20) break
  }
  if (novos.length > 0) {
    await Promise.allSettled(
      novos.map((r) =>
        prisma.pcaMatch.upsert({
          where: {
            organizationId_orgaoCnpj_sequencialPca_numeroItem: {
              organizationId: orgId,
              orgaoCnpj: r.orgaoCnpj,
              sequencialPca: r.sequencialPca,
              numeroItem: r.numeroItem,
            },
          },
          create: {
            organizationId: orgId,
            orgaoCnpj: r.orgaoCnpj,
            orgaoNome: r.orgaoNome,
            sequencialPca: r.sequencialPca,
            numeroItem: r.numeroItem,
            descricao: r.descricao,
            valorTotal: r.valorTotal,
            categoriaItem: r.categoriaItem,
            dataDesejada: r.dataDesejada,
            matchedKeyword: r.matchedKeyword,
            pncpOrgaoUrl: r.pncpOrgaoUrl,
          },
          update: {},
        }),
      ),
    )
    return NextResponse.json({
      matches: novos,
      totalEncontrado: novos.length,
      organsScanned: 0,
      cached: "global",
    })
  }

  // Órgãos do cache de contratos da empresa
  const cachedOrgans = orgCnpj
    ? await prisma.pncpContratoCache.findMany({
        where: { cnpjFornecedor: orgCnpj },
        select: { cnpjOrgao: true, nomeOrgao: true },
        distinct: ["cnpjOrgao"],
        take: MAX_ORGANS,
      })
    : []

  if (cachedOrgans.length === 0) {
    return NextResponse.json({ matches: [], reason: "no_organs" })
  }

  const matches: Array<{
    orgaoCnpj: string
    orgaoNome: string
    descricao: string
    valorTotal: number | null
    matchedKeyword: string
    dataDesejada: string | null
    categoriaItem: string | null
    pncpOrgaoUrl: string
  }> = []

  for (const organ of cachedOrgans) {
    if (!organ.cnpjOrgao) continue
    try {
      const units = await fetchPcaUnits(organ.cnpjOrgao, ano, 1)
      const unitsToProcess = units.slice(0, MAX_UNITS_PER_ORGAN)

      for (const unit of unitsToProcess) {
        const items = await fetchPcaItems(organ.cnpjOrgao, ano, unit.sequencialPca, 1)
        const matched = matchPcaItems(items, keywords)

        for (const { item, keyword } of matched) {
          // Persiste no banco
          try {
            await prisma.pcaMatch.upsert({
              where: {
                organizationId_orgaoCnpj_sequencialPca_numeroItem: {
                  organizationId: orgId,
                  orgaoCnpj: organ.cnpjOrgao,
                  sequencialPca: item.sequencialPca,
                  numeroItem: item.numeroItem,
                },
              },
              create: {
                organizationId: orgId,
                orgaoCnpj: organ.cnpjOrgao,
                orgaoNome: organ.nomeOrgao ?? "",
                sequencialPca: item.sequencialPca,
                numeroItem: item.numeroItem,
                descricao: item.descricao,
                valorTotal: item.valorTotal,
                categoriaItem: item.categoriaItemPcaNome ?? null,
                dataDesejada: item.dataDesejada ?? null,
                matchedKeyword: keyword,
                pncpOrgaoUrl: buildPcaUrl(organ.cnpjOrgao, ano),
              },
              update: {
                descricao: item.descricao,
                valorTotal: item.valorTotal,
                categoriaItem: item.categoriaItemPcaNome ?? null,
                dataDesejada: item.dataDesejada ?? null,
                matchedKeyword: keyword,
              },
            })
          } catch {
            // Ignora erros de upsert individual
          }

          matches.push({
            orgaoCnpj: organ.cnpjOrgao,
            orgaoNome: organ.nomeOrgao ?? "",
            descricao: item.descricao,
            valorTotal: item.valorTotal,
            matchedKeyword: keyword,
            dataDesejada: item.dataDesejada ?? null,
            categoriaItem: item.categoriaItemPcaNome ?? null,
            pncpOrgaoUrl: buildPcaUrl(organ.cnpjOrgao, ano),
          })
        }
      }
    } catch {
      // Ignora erros por órgão
    }
  }

  // Ordena por valor descendente
  matches.sort((a, b) => (b.valorTotal ?? 0) - (a.valorTotal ?? 0))

  return NextResponse.json({
    matches: matches.slice(0, 20),
    totalEncontrado: matches.length,
    organsScanned: cachedOrgans.length,
  })
}

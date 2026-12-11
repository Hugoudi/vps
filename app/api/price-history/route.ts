/**
 * GET /api/price-history?q=descricao+do+item
 *
 * Retorna histórico de preços das ATAs da organização para itens
 * cuja descrição contém o termo buscado.
 *
 * Resposta:
 *   { query, count, min, max, avg, referenceAvg, items[] }
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requirePermission } from "@/lib/auth"

export const runtime = "nodejs"

export async function GET(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err
  if (!user.organizationId) {
    return NextResponse.json({ error: "Usuário sem organização" }, { status: 400 })
  }

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim()
  if (q.length < 2) {
    return NextResponse.json({ error: "Parâmetro q deve ter ao menos 2 caracteres" }, { status: 400 })
  }

  // Busca todos os AtaItems da organização cujo BidItem.description contém o termo
  const ataItems = await prisma.ataItem.findMany({
    where: {
      ata: {
        proposal: {
          bid: {
            organizationId: user.organizationId,
          },
        },
      },
      bidItem: {
        description: { contains: q, mode: "insensitive" },
      },
      valorUnitario: { gt: 0 },
    },
    select: {
      valorUnitario: true,
      marca:         true,
      modelo:        true,
      bidItem: {
        select: {
          description:    true,
          referencePrice: true,
        },
      },
      ata: {
        select: {
          numero:     true,
          dataInicio: true,
          proposal: {
            select: {
              bid: {
                select: { orgao: true },
              },
            },
          },
        },
      },
    },
    orderBy: { ata: { dataInicio: "desc" } },
    take: 30,
  })

  if (ataItems.length === 0) {
    return NextResponse.json({ query: q, count: 0, min: null, max: null, avg: null, referenceAvg: null, items: [] })
  }

  const prices = ataItems.map((i) => i.valorUnitario)
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  const avg = prices.reduce((a, b) => a + b, 0) / prices.length

  const refPrices = ataItems
    .map((i) => i.bidItem.referencePrice)
    .filter((v): v is number => typeof v === "number" && v > 0)
  const referenceAvg = refPrices.length > 0
    ? refPrices.reduce((a, b) => a + b, 0) / refPrices.length
    : null

  const items = ataItems.map((i) => ({
    ataNumero:    i.ata.numero ?? "—",
    dataInicio:   i.ata.dataInicio.toISOString(),
    orgao:        i.ata.proposal.bid.orgao,
    descricao:    i.bidItem.description,
    valorUnitario: i.valorUnitario,
    marca:         i.marca ?? null,
    modelo:        i.modelo ?? null,
    precoReferencia: i.bidItem.referencePrice ?? null,
  }))

  return NextResponse.json({ query: q, count: ataItems.length, min, max, avg, referenceAvg, items })
}

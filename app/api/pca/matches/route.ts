/**
 * GET /api/pca/matches
 *
 * Retorna os itens do PCA (Plano de Contratações Anuais) que correspondem
 * às keywords monitoradas da organização do usuário logado.
 *
 * Estes itens foram coletados pelo cron /api/cron/pca-scan e representam
 * intenções de compra ANTES da publicação da licitação no PNCP.
 *
 * Query params:
 *   keyword  — filtrar por keyword específica
 *   limit    — máximo de resultados (padrão: 50)
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requirePermission } from "@/lib/auth"

export const runtime = "nodejs"

export async function GET(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err

  const orgId = user.organizationId
  if (!orgId) return NextResponse.json({ matches: [] })

  const { searchParams } = req.nextUrl
  const keyword = searchParams.get("keyword") ?? undefined
  const limit = Math.min(500, parseInt(searchParams.get("limit") ?? "200", 10))

  const matches = await prisma.pcaMatch.findMany({
    where: {
      organizationId: orgId,
      ...(keyword ? { matchedKeyword: { contains: keyword, mode: "insensitive" } } : {}),
    },
    orderBy: [{ valorTotal: "desc" }],
    take: limit,
    select: {
      id: true,
      orgaoCnpj: true,
      orgaoNome: true,
      descricao: true,
      valorTotal: true,
      categoriaItem: true,
      dataDesejada: true,
      matchedKeyword: true,
      pncpOrgaoUrl: true,
      createdAt: true,
      sequencialPca: true,
      numeroItem: true,
    },
  })

  return NextResponse.json({ matches })
}

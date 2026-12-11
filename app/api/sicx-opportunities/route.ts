/**
 * /api/sicx-opportunities
 *
 * GET — lista oportunidades do marketplace Contrata+Brasil / Sicx
 *       (catálogo global, sem filtro de org — alimentado pelo coletor externo)
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requirePermission } from "@/lib/auth"

export const runtime = "nodejs"

export async function GET(req: NextRequest) {
  const t0 = Date.now()
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err

  const sp             = req.nextUrl.searchParams
  const page           = Math.max(1, parseInt(sp.get("page") ?? "1"))
  const limit          = Math.min(200, Math.max(1, parseInt(sp.get("limit") ?? "50")))
  const skip           = (page - 1) * limit
  const ufFilter       = sp.get("uf") || undefined
  const cidadeFilter   = sp.get("cidade") || undefined
  const atividadeFilter = sp.get("atividade") || undefined
  const statusFilter   = sp.get("status") || "ABERTA"
  const q              = sp.get("q") || undefined
  const dateFrom       = sp.get("dateFrom") || undefined
  const dateTo         = sp.get("dateTo") || undefined

  const dateWhere: Record<string, unknown> = {}
  if (dateFrom) dateWhere.gte = new Date(`${dateFrom}T00:00:00`)
  if (dateTo)   dateWhere.lte = new Date(`${dateTo}T23:59:59`)

  const where = {
    ...(statusFilter && statusFilter !== "TODAS" ? { status: statusFilter } : {}),
    ...(ufFilter ? { uf: ufFilter } : {}),
    ...(cidadeFilter ? { cidade: { contains: cidadeFilter, mode: "insensitive" as const } } : {}),
    ...(atividadeFilter ? { atividade: { contains: atividadeFilter, mode: "insensitive" as const } } : {}),
    ...(q ? {
      OR: [
        { titulo:    { contains: q, mode: "insensitive" as const } },
        { objeto:    { contains: q, mode: "insensitive" as const } },
        { orgaoNome: { contains: q, mode: "insensitive" as const } },
      ],
    } : {}),
    ...((dateFrom || dateTo) ? { dataLimite: dateWhere } : {}),
  }

  const [opportunities, total] = await Promise.all([
    prisma.sicxOpportunity.findMany({
      where,
      // Prazo mais próximo primeiro; sem prazo vai pro fim (NULLS LAST no ASC)
      orderBy: [{ dataLimite: "asc" }, { createdAt: "desc" }],
      skip,
      take: limit,
    }),
    prisma.sicxOpportunity.count({ where }),
  ])

  const elapsed = Date.now() - t0
  if (elapsed > 500) {
    console.warn(`[perf] GET /api/sicx-opportunities ${elapsed}ms (page=${page} limit=${limit} total=${total})`)
  }

  return NextResponse.json({ opportunities, total, page, limit }, {
    headers: { "X-Response-Time-ms": String(elapsed) },
  })
}

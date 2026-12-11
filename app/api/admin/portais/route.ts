/**
 * GET /api/admin/portais   — lista todos os portais
 * POST /api/admin/portais  — cria novo portal
 *
 * Acesso: apenas admins (super_admin)
 */

import { NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { getCurrentUser } from "@/lib/auth"

async function requireSuperAdmin() {
  const user = await getCurrentUser()
  if (!user) return [null, NextResponse.json({ error: "Não autenticado" }, { status: 401 })] as const
  if (!(user as Record<string, unknown>).isSuperAdmin) return [null, NextResponse.json({ error: "Acesso negado" }, { status: 403 })] as const
  return [user, null] as const
}

export async function GET(req: Request) {
  const [, err] = await requireSuperAdmin()
  if (err) return err

  const { searchParams } = new URL(req.url)
  const page       = Math.max(1, parseInt(searchParams.get("page") ?? "1"))
  const pageSize   = Math.min(100, parseInt(searchParams.get("pageSize") ?? "50"))
  const plataforma = searchParams.get("plataforma") ?? undefined
  const uf         = searchParams.get("uf") ?? undefined
  const q          = searchParams.get("q") ?? undefined
  const apenasAtivos = searchParams.get("ativos") === "true"

  const where: Record<string, unknown> = {}
  if (plataforma && plataforma !== "ALL") where.plataforma = plataforma
  if (uf && uf !== "ALL") where.uf = uf
  if (apenasAtivos) where.isActive = true
  if (q) where.nome = { contains: q, mode: "insensitive" }

  const [portais, total] = await Promise.all([
    prisma.portalScraperConfig.findMany({
      where,
      orderBy: [{ isActive: "desc" }, { plataforma: "asc" }, { nome: "asc" }],
      include: { _count: { select: { portalAlerta: true } } },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.portalScraperConfig.count({ where }),
  ])

  return NextResponse.json({ portais, total, page, pageSize, pages: Math.ceil(total / pageSize) })
}

export async function POST(req: Request) {
  const [, err] = await requireSuperAdmin()
  if (err) return err

  const body = await req.json()
  const { plataforma, nome, municipio, uf, baseUrl, isActive = true } = body

  if (!plataforma || !nome || !baseUrl) {
    return NextResponse.json(
      { error: "plataforma, nome e baseUrl são obrigatórios" },
      { status: 400 }
    )
  }

  // Validar URL
  try {
    new URL(baseUrl)
  } catch {
    return NextResponse.json({ error: "baseUrl inválida" }, { status: 400 })
  }

  const portal = await prisma.portalScraperConfig.create({
    data: { plataforma, nome, municipio, uf, baseUrl, isActive },
  })

  return NextResponse.json({ portal }, { status: 201 })
}

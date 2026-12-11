/**
 * GET  /api/portal-alertas  — lista alertas dos portais extras (BLL, Licitanet, Betha…)
 * POST /api/portal-alertas  — marcar como lido / importado
 * DELETE /api/portal-alertas?id= — deletar alerta
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requirePermission } from "@/lib/auth"

export const runtime = "nodejs"

export async function GET(req: NextRequest) {
  const t0 = Date.now()
  try {
    const [user, err] = await requirePermission("canViewBids")
    if (err) return err
    if (!user.organizationId) {
      return NextResponse.json({ error: "Usuário sem organização" }, { status: 400 })
    }

    const sp     = req.nextUrl.searchParams
    const limit  = Math.min(500, parseInt(sp.get("limit") ?? "100"))
    const unread = sp.get("unread") === "1"

    const where = {
      organizationId: user.organizationId,
      ...(unread ? { isRead: false } : {}),
    }

    const [alertas, total] = await Promise.all([
      prisma.portalAlerta.findMany({
        where,
        orderBy: [{ dataPublicacao: "desc" }, { createdAt: "desc" }],
        take: limit,
        include: {
          portalScraperConfig: {
            select: { nome: true, plataforma: true },
          },
        },
      }),
      prisma.portalAlerta.count({ where }),
    ])

    const elapsed = Date.now() - t0
    if (elapsed > 500) {
      console.warn(`[perf] GET /api/portal-alertas ${elapsed}ms (limit=${limit} total=${total})`)
    }

    return NextResponse.json({ alertas, total }, {
      headers: { "X-Response-Time-ms": String(elapsed) },
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error("[portal-alertas] erro:", msg)
    return NextResponse.json({ error: msg, alertas: [], total: 0 }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err
  if (!user.organizationId) {
    return NextResponse.json({ error: "Usuário sem organização" }, { status: 400 })
  }

  const body = await req.json().catch(() => ({}))
  const { id, action } = body as { id?: string; action?: "read" | "import" }

  if (!id || !action) {
    return NextResponse.json({ error: "id e action são obrigatórios" }, { status: 400 })
  }

  const alerta = await prisma.portalAlerta.findFirst({
    where: { id, organizationId: user.organizationId },
  })
  if (!alerta) {
    return NextResponse.json({ error: "Alerta não encontrado" }, { status: 404 })
  }

  if (action === "read") {
    await prisma.portalAlerta.update({ where: { id }, data: { isRead: true } })
    return NextResponse.json({ ok: true })
  }

  if (action === "import") {
    await prisma.portalAlerta.update({
      where: { id },
      data: { isRead: true, isImported: true },
    })
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: "action inválida" }, { status: 400 })
}

export async function DELETE(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err
  if (!user.organizationId) {
    return NextResponse.json({ error: "Usuário sem organização" }, { status: 400 })
  }

  const id = req.nextUrl.searchParams.get("id")
  if (!id) {
    return NextResponse.json({ error: "id obrigatório" }, { status: 400 })
  }

  const alerta = await prisma.portalAlerta.findFirst({
    where: { id, organizationId: user.organizationId },
  })
  if (!alerta) {
    return NextResponse.json({ error: "Alerta não encontrado" }, { status: 404 })
  }

  await prisma.portalAlerta.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}

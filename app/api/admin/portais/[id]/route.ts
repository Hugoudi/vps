/**
 * PATCH /api/admin/portais/[id]  — atualiza portal
 * DELETE /api/admin/portais/[id] — remove portal + alertas
 *
 * Acesso: apenas admins (super_admin)
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { getCurrentUser } from "@/lib/auth"

async function requireSuperAdmin() {
  const user = await getCurrentUser()
  if (!user) return [null, NextResponse.json({ error: "Não autenticado" }, { status: 401 })] as const
  if (!(user as Record<string, unknown>).isSuperAdmin) return [null, NextResponse.json({ error: "Acesso negado" }, { status: 403 })] as const
  return [user, null] as const
}

interface Params {
  params: Promise<{ id: string }>
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const [, err] = await requireSuperAdmin()
  if (err) return err

  const { id } = await params
  const body = await req.json()

  // Sanitizar campos permitidos
  const allowed = [
    "plataforma",
    "nome",
    "municipio",
    "uf",
    "baseUrl",
    "isActive",
  ] as const
  type AllowedKey = (typeof allowed)[number]

  const data: Record<string, unknown> = {}
  for (const key of allowed) {
    if (key in body) data[key] = body[key]
  }

  // Validar URL se fornecida
  if (data.baseUrl) {
    try {
      new URL(data.baseUrl as string)
    } catch {
      return NextResponse.json({ error: "baseUrl inválida" }, { status: 400 })
    }
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const portal = await prisma.portalScraperConfig.update({
      where: { id },
      data: data as any,
    })
    return NextResponse.json({ portal })
  } catch {
    return NextResponse.json({ error: "Portal não encontrado" }, { status: 404 })
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const [, err] = await requireSuperAdmin()
  if (err) return err

  const { id } = await params

  try {
    // Remover alertas relacionados primeiro
    await prisma.portalAlerta.deleteMany({ where: { portalId: id } })
    await prisma.portalScraperConfig.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: "Portal não encontrado" }, { status: 404 })
  }
}

/**
 * GET    /api/impugnacao/[id]  — detalhe + texto completo
 * PATCH  /api/impugnacao/[id]  — atualizar status
 * DELETE /api/impugnacao/[id]  — excluir
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requirePermission } from "@/lib/auth"

export const runtime = "nodejs"
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: Ctx) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err
  const { id } = await params

  const impugnacao = await prisma.impugnacao.findFirst({
    where: { id, organizationId: user.organizationId ?? undefined },
  })
  if (!impugnacao) return NextResponse.json({ error: "Não encontrado" }, { status: 404 })
  return NextResponse.json({ impugnacao })
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const [user, err] = await requirePermission("canEditBids")
  if (err) return err
  const { id } = await params

  const existing = await prisma.impugnacao.findFirst({
    where: { id, organizationId: user.organizationId ?? undefined },
  })
  if (!existing) return NextResponse.json({ error: "Não encontrado" }, { status: 404 })

  const { status } = await req.json()
  const impugnacao = await prisma.impugnacao.update({
    where: { id },
    data: { status },
  })
  return NextResponse.json({ impugnacao })
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const [user, err] = await requirePermission("canDeleteBids")
  if (err) return err
  const { id } = await params

  const existing = await prisma.impugnacao.findFirst({
    where: { id, organizationId: user.organizationId ?? undefined },
  })
  if (!existing) return NextResponse.json({ error: "Não encontrado" }, { status: 404 })

  await prisma.impugnacao.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}

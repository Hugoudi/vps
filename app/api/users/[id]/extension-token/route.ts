import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requirePermission } from "@/lib/auth"
import { randomBytes } from "crypto"

export const runtime = "nodejs"
export const dynamic = "force-dynamic";

// GET → retorna o token da extensão do usuário (admin)
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const [, err] = await requirePermission("canManageUsers")
  if (err) return err

  const { id } = await params
  const user = await prisma.user.findUnique({
    where: { id },
    select: { extensionApiToken: true },
  })
  if (!user) return NextResponse.json({ error: "Usuário não encontrado" }, { status: 404 })

  return NextResponse.json({ token: user.extensionApiToken ?? null })
}

// POST → gera (ou regenera) o token da extensão do usuário (admin)
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const [, err] = await requirePermission("canManageUsers")
  if (err) return err

  const { id } = await params
  const exists = await prisma.user.findUnique({ where: { id }, select: { id: true } })
  if (!exists) return NextResponse.json({ error: "Usuário não encontrado" }, { status: 404 })

  const token = randomBytes(32).toString("hex")
  await prisma.user.update({ where: { id }, data: { extensionApiToken: token } })

  return NextResponse.json({ token })
}

// DELETE → revoga o token da extensão do usuário (admin)
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const [, err] = await requirePermission("canManageUsers")
  if (err) return err

  const { id } = await params
  await prisma.user.update({ where: { id }, data: { extensionApiToken: null } })

  return NextResponse.json({ ok: true })
}

import { NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { getCurrentUser } from "@/lib/auth"
import { randomBytes } from "crypto"

export const runtime = "nodejs"

// GET → retorna o token atual do usuário logado
export async function GET() {
  const me = await getCurrentUser()
  if (!me) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const user = await prisma.user.findUnique({
    where: { id: me.id },
    select: { extensionApiToken: true },
  })

  return NextResponse.json({ token: user?.extensionApiToken ?? null })
}

// POST → gera (ou regenera) o token da extensão
export async function POST() {
  const me = await getCurrentUser()
  if (!me) return NextResponse.json({ error: "Não autenticado" }, { status: 401 })

  const token = randomBytes(32).toString("hex")

  await prisma.user.update({
    where: { id: me.id },
    data: { extensionApiToken: token },
  })

  return NextResponse.json({ token })
}

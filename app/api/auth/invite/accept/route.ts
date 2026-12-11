import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { prisma } from '@/lib/db'
import bcrypt from 'bcryptjs'
import { generateSessionToken, sessionCookieOptions, sessionExpiresAt } from '@/lib/auth'
import { cookies } from 'next/headers'

// POST /api/auth/invite/accept — Aceita convite, define senha e cria sessão
export async function POST(req: NextRequest) {
  try {
    const { token, name, password } = await req.json()
    if (!token || !name || !password) {
      return NextResponse.json({ error: 'Dados incompletos' }, { status: 400 })
    }
    if (password.length < 8) {
      return NextResponse.json({ error: 'Senha deve ter pelo menos 8 caracteres' }, { status: 400 })
    }

    const user = await prisma.user.findFirst({
      where: {
        inviteToken: token,
        inviteExpiresAt: { gt: new Date() },
      },
    })

    if (!user) return NextResponse.json({ error: 'Convite inválido ou expirado' }, { status: 400 })

    const hash = await bcrypt.hash(password, 12)
    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: {
        name: name.trim(),
        password: hash,
        isActive: true,
        emailVerifiedAt: new Date(), // Email verified via invite
        inviteToken: null,
        inviteExpiresAt: null,
      },
    })

    // Create session
    const sessionToken = generateSessionToken()
    const expiresAt = sessionExpiresAt()
    await prisma.session.create({
      data: {
        id: randomUUID(),
        token: sessionToken,
        userId: updatedUser.id,
        organizationId: updatedUser.organizationId ?? undefined,
        expiresAt,
      },
    })

    const cookieStore = await cookies()
    cookieStore.set(sessionCookieOptions(expiresAt).name, sessionToken, sessionCookieOptions(expiresAt))

    return NextResponse.json({ ok: true, redirectTo: '/' })
  } catch (err) {
    console.error('[invite/accept]', err)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

// GET /api/auth/invite/accept?token= — Valida token antes de exibir o formulário
export async function GET(req: NextRequest) {
  try {
    const token = req.nextUrl.searchParams.get('token')
    if (!token) return NextResponse.json({ error: 'Token obrigatório' }, { status: 400 })

    const user = await prisma.user.findFirst({
      where: {
        inviteToken: token,
        inviteExpiresAt: { gt: new Date() },
      },
      include: { organization: { select: { name: true } } },
    })

    if (!user) return NextResponse.json({ error: 'Convite inválido ou expirado' }, { status: 400 })

    return NextResponse.json({ ok: true, email: user.email, orgName: user.organization?.name ?? '' })
  } catch (err) {
    console.error('[invite/accept GET]', err)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { requirePermission } from '@/lib/auth'
import { sendInviteEmail } from '@/lib/email'
import { randomBytes } from 'crypto'

// POST /api/auth/invite — Envia convite para um novo usuário
export async function POST(req: NextRequest) {
  const [user, err] = await requirePermission('canManageUsers')
  if (err) return err

  try {
    const { email, role } = await req.json()
    if (!email) return NextResponse.json({ error: 'Email obrigatório' }, { status: 400 })
    if (!user.organizationId) return NextResponse.json({ error: 'Sem organização' }, { status: 400 })

    const org = await prisma.organization.findUnique({ where: { id: user.organizationId } })
    if (!org) return NextResponse.json({ error: 'Organização não encontrada' }, { status: 404 })

    // Check plan limit
    const currentUsers = await prisma.user.count({ where: { organizationId: user.organizationId, isActive: true } })
    if (currentUsers >= org.maxUsers) {
      return NextResponse.json({ error: `Limite de ${org.maxUsers} usuários atingido. Faça upgrade do plano.` }, { status: 403 })
    }

    // Check if email already in org
    const existing = await prisma.user.findFirst({
      where: { email: email.toLowerCase().trim(), organizationId: user.organizationId },
    })
    if (existing) return NextResponse.json({ error: 'Usuário já existe nesta organização' }, { status: 409 })

    const token = randomBytes(32).toString('hex')
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000) // 72 horas

    // Create placeholder user with invite token
    await prisma.user.create({
      data: {
        email: email.toLowerCase().trim(),
        name: email.split('@')[0],
        password: '', // Will be set on accept
        role: role ?? 'USUARIO',
        isActive: false, // Not active until invite accepted
        organizationId: user.organizationId,
        inviteToken: token,
        inviteExpiresAt: expiresAt,
        invitedByUserId: user.id,
        updatedAt: new Date(),
      },
    })

    await sendInviteEmail(email, token, org.name, user.name)
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[invite]', err)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

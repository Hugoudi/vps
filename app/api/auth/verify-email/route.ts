import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'

// GET /api/auth/verify-email?token=
// Apenas VALIDA o token — não executa a verificação.
// Scanners de email (SafeLinks, Proofpoint) prefetcham GETs: se a mutação
// acontecer no GET, o email é "verificado" sem nenhum humano ter clicado.
// A verificação real acontece no POST, disparado por um botão na página.
export async function GET(req: NextRequest) {
  try {
    const token = req.nextUrl.searchParams.get('token')
    if (!token) return NextResponse.json({ error: 'Token obrigatório' }, { status: 400 })

    const user = await prisma.user.findFirst({
      where: { emailVerificationToken: token, isActive: true },
    })

    if (user) return NextResponse.json({ ok: true, valid: true })

    // Token não bate — pode já ter sido consumido numa verificação anterior
    return NextResponse.json({ error: 'Token inválido' }, { status: 400 })
  } catch (err) {
    console.error('[verify-email]', err)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()

    // Modo 1: { token } → executa a verificação (ação humana explícita)
    if (body.token) {
      const user = await prisma.user.findFirst({
        where: { emailVerificationToken: body.token, isActive: true },
      })

      if (!user) return NextResponse.json({ error: 'Token inválido' }, { status: 400 })
      if (user.emailVerifiedAt) return NextResponse.json({ ok: true, alreadyVerified: true })

      await prisma.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: new Date(), emailVerificationToken: null },
      })

      // Mede a confirmação no funil — sem isso não sabemos quantos % verificam
      const { trackFunnelEvent } = await import('@/lib/funnel-db')
      trackFunnelEvent({
        stage:          'acquisition',
        event:          'email:verified',
        organizationId: user.organizationId ?? undefined,
        email:          user.email ?? undefined,
      }).catch(() => {})

      return NextResponse.json({ ok: true })
    }

    // Modo 2: { email } → reenvia email de verificação
    const { email } = body
    if (!email) return NextResponse.json({ error: 'Email obrigatório' }, { status: 400 })

    const user = await prisma.user.findFirst({
      where: { email: email.toLowerCase().trim(), isActive: true },
    })

    if (!user || user.emailVerifiedAt) return NextResponse.json({ ok: true })

    const { randomBytes } = await import('crypto')
    const token = randomBytes(32).toString('hex')

    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerificationToken: token },
    })

    const { sendVerificationEmail } = await import('@/lib/email')
    await sendVerificationEmail(user.email, user.name, token)

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[verify-email]', err)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

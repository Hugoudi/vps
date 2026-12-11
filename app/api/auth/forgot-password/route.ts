import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { sendPasswordResetEmail } from '@/lib/email'
import { randomBytes } from 'crypto'

export async function POST(req: NextRequest) {
  try {
    const { email } = await req.json()
    if (!email) return NextResponse.json({ error: 'Email obrigatório' }, { status: 400 })

    const user = await prisma.user.findFirst({
      where: { email: email.toLowerCase().trim(), isActive: true },
    })

    // Always return 200 to avoid user enumeration
    if (!user) return NextResponse.json({ ok: true })

    const token = randomBytes(32).toString('hex')
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000) // 1 hora

    await prisma.user.update({
      where: { id: user.id },
      data: { passwordResetToken: token, passwordResetExpiresAt: expiresAt },
    })

    await sendPasswordResetEmail(user.email, user.name, token)
    console.log(`[forgot-password] email enviado para ${user.email}`)
    return NextResponse.json({ ok: true })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[forgot-password] ERRO ao enviar email de reset:', msg)
    console.error('[forgot-password] stack:', err instanceof Error ? err.stack : '')
    // Still return 200 on error to avoid enumeration
    return NextResponse.json({ ok: true })
  }
}

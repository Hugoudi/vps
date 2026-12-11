/**
 * GET  /api/settings/notifications  → retorna whatsappNumber do usuário
 * POST /api/settings/notifications  → salva whatsappNumber do usuário
 */

import { NextRequest, NextResponse, after } from "next/server"
import { prisma } from "@/lib/db"
import { requirePermission } from "@/lib/auth"
import { isMobileBR } from "@/lib/whatsapp-notify"
import { z } from "zod"

export const runtime = "nodejs"

const updateSchema = z.object({
  whatsappNumber: z.string().max(20).optional().nullable(),
})

export async function GET(_req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err

  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { whatsappNumber: true },
  })

  return NextResponse.json({ whatsappNumber: dbUser?.whatsappNumber ?? null })
}

export async function POST(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err

  const body = updateSchema.safeParse(await req.json().catch(() => ({})))
  if (!body.success) {
    return NextResponse.json({ error: "Dados inválidos" }, { status: 400 })
  }

  // Só celular com WhatsApp (DDD + 9 + número). Fixo salvo aqui virava
  // mensagem da jornada que nunca chega — o número fica pra company.telefone.
  if (body.data.whatsappNumber && !isMobileBR(body.data.whatsappNumber)) {
    return NextResponse.json(
      { error: "Informe um celular com WhatsApp (DDD + 9 + número). Fixo não recebe." },
      { status: 400 },
    )
  }

  const antes = await prisma.user.findUnique({
    where: { id: user.id },
    select: { whatsappNumber: true },
  })

  await prisma.user.update({
    where: { id: user.id },
    data: { whatsappNumber: body.data.whatsappNumber ?? null },
  })

  // Número novo (não tinha antes) → entra na jornada do Gabriel agora,
  // não no cron de amanhã. Erro na fila nunca derruba o save.
  if (!antes?.whatsappNumber && body.data.whatsappNumber && user.organizationId) {
    after(async () => {
      const { enqueueSignupJourney } = await import("@/lib/wa-journey")
      await enqueueSignupJourney(user.organizationId!)
    })
  }

  return NextResponse.json({ ok: true })
}

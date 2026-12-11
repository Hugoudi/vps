import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";

/**
 * POST /api/admin/outreach/reply
 * Body: { email: string }
 *
 * Marca a sequência de outreach do lead como REPLIED e para a cadência.
 * Usar quando um reply chegar na caixa contato@ — o cron de follow-up
 * só envia para status PENDING, então isso encerra a sequência na hora.
 */
export async function POST(req: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const body = await req.json().catch(() => ({}));
  const email = typeof body.email === "string" ? body.email.toLowerCase().trim() : "";
  if (!email) {
    return NextResponse.json({ error: "email é obrigatório" }, { status: 400 });
  }

  const updated = await prisma.outreachSequence.updateMany({
    where: { email, status: { in: ["PENDING", "SENT"] } },
    data: { status: "REPLIED", repliedAt: new Date(), nextStepAt: null },
  });

  if (updated.count === 0) {
    return NextResponse.json({ ok: false, msg: "Nenhuma sequência ativa para este email" }, { status: 404 });
  }

  return NextResponse.json({ ok: true, paradas: updated.count, email });
}

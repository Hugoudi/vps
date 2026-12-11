import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const subscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
  userAgent: z.string().max(300).optional(),
});

// ── POST /api/push/subscribe ──────────────────────────────────────────────────
// Registra (ou atualiza) a inscrição Web Push deste dispositivo.
export async function POST(req: NextRequest) {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;

    const body = subscribeSchema.parse(await req.json());

    const sub = await prisma.pushSubscription.upsert({
      where: { endpoint: body.endpoint },
      create: {
        userId: user.id,
        endpoint: body.endpoint,
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
        userAgent: body.userAgent ?? req.headers.get("user-agent")?.slice(0, 300),
        updatedAt: new Date(),
      },
      update: {
        // Endpoint já existia (reinscrição ou troca de conta no mesmo browser)
        userId: user.id,
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
        userAgent: body.userAgent ?? req.headers.get("user-agent")?.slice(0, 300),
        updatedAt: new Date(),
      },
    });

    return NextResponse.json({ ok: true, id: sub.id });
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: err.errors }, { status: 422 });
    logger.error({ err }, "[push/subscribe] POST erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

// ── DELETE /api/push/subscribe ────────────────────────────────────────────────
// Remove a inscrição deste dispositivo (usuário desativou notificações).
export async function DELETE(req: NextRequest) {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;

    const body = await req.json().catch(() => ({}));
    const endpoint = typeof body?.endpoint === "string" ? body.endpoint : null;
    if (!endpoint) return NextResponse.json({ error: "endpoint obrigatório" }, { status: 400 });

    await prisma.pushSubscription.deleteMany({
      where: { endpoint, userId: user.id },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error({ err }, "[push/subscribe] DELETE erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

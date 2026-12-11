import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { sendPushToUsers } from "@/lib/push";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ── POST /api/push/test ───────────────────────────────────────────────────────
// Dispara um push de teste para todos os dispositivos do usuário logado.
export async function POST() {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;

    const sent = await sendPushToUsers([user.id], {
      title: "Licite Agora Monitor",
      body: "Notificações ativadas! Você receberá um push a cada mensagem nova no chat do pregão.",
      url: "/monitor",
      tag: "push-test",
    });

    return NextResponse.json({ ok: true, devices: sent });
  } catch (err) {
    logger.error({ err }, "[push/test] erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

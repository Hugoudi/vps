import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ── GET /api/bid-monitors/[id]/messages?limit=100&before=<ISO> ────────────────
// Chat completo do monitor — alimenta a visão mobile.
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;
    const { id } = await params;

    const monitor = await prisma.bidMonitor.findFirst({
      where: { id, organizationId: user.organizationId ?? "" },
      select: { id: true },
    });
    if (!monitor) return NextResponse.json({ error: "Não encontrado" }, { status: 404 });

    const url = new URL(req.url);
    const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") ?? "100", 10) || 100, 1), 500);
    const before = url.searchParams.get("before");

    const messages = await prisma.bidMonitorMessage.findMany({
      where: {
        monitorId: id,
        ...(before ? { createdAt: { lt: new Date(before) } } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        sender: true,
        text: true,
        sentAt: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ messages, count: messages.length });
  } catch (err) {
    logger.error({ err }, "[bid-monitors/[id]/messages] GET erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

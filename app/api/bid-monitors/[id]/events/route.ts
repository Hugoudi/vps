import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ── GET /api/bid-monitors/[id]/events ────────────────────────────────────────
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;
    const { id } = await params;

    // Garante que o monitor pertence à organização do usuário
    const monitor = await prisma.bidMonitor.findFirst({
      where: { id, organizationId: user.organizationId ?? "" },
    });
    if (!monitor) return NextResponse.json({ error: "Não encontrado" }, { status: 404 });

    const { searchParams } = new URL(request.url);
    const limit = Math.min(Number(searchParams.get("limit") ?? "100"), 500);
    const cursor = searchParams.get("cursor") ?? undefined;

    const events = await prisma.bidMonitorEvent.findMany({
      where: { monitorId: id },
      orderBy: { createdAt: "desc" },
      take: limit,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    const nextCursor = events.length === limit ? events[events.length - 1].id : null;

    return NextResponse.json({ events, nextCursor, monitorLabel: monitor.label });
  } catch (err) {
    logger.error({ err }, "[bid-monitors/[id]/events] GET erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z.object({
  label:           z.string().min(1).max(200).optional(),
  alertKeywords:   z.array(z.string()).optional(),
  isActive:        z.boolean().optional(),
  intervalSeconds: z.number().int().min(30).max(3600).optional(),
});

// ── GET /api/bid-monitors/[id] ────────────────────────────────────────────────
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;
    const { id } = await params;

    const monitor = await prisma.bidMonitor.findFirst({
      where: { id, organizationId: user.organizationId ?? "" },
      include: {
        bidMonitorEvent: {
          orderBy: { createdAt: "desc" },
          take: 50,
        },
      },
    });

    if (!monitor) return NextResponse.json({ error: "Não encontrado" }, { status: 404 });
    return NextResponse.json(monitor);
  } catch (err) {
    logger.error({ err }, "[bid-monitors/[id]] GET erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

// ── PATCH /api/bid-monitors/[id] ──────────────────────────────────────────────
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const [user, err] = await requirePermission("canEditBids");
    if (err) return err;
    const { id } = await params;

    const existing = await prisma.bidMonitor.findFirst({
      where: { id, organizationId: user.organizationId ?? "" },
    });
    if (!existing) return NextResponse.json({ error: "Não encontrado" }, { status: 404 });

    const body = patchSchema.parse(await request.json());
    const updated = await prisma.bidMonitor.update({
      where: { id },
      data: body,
    });

    return NextResponse.json(updated);
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: err.errors }, { status: 422 });
    logger.error({ err }, "[bid-monitors/[id]] PATCH erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

// ── DELETE /api/bid-monitors/[id] ─────────────────────────────────────────────
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const [user, err] = await requirePermission("canDeleteBids");
    if (err) return err;
    const { id } = await params;

    const existing = await prisma.bidMonitor.findFirst({
      where: { id, organizationId: user.organizationId ?? "" },
    });
    if (!existing) return NextResponse.json({ error: "Não encontrado" }, { status: 404 });

    await prisma.bidMonitor.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error({ err }, "[bid-monitors/[id]] DELETE erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

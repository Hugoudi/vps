
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { extractSessionId } from "@/lib/bid-monitor";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";

const createSchema = z.object({
  label:          z.string().min(1).max(200),
  platform:       z.enum(["LICITANET","BLL","COMPRASNET","COMPRAS_PUBLICAS","BEC_SP","LICITAR_DIGITAL","OUTRO"]),
  sessionUrl:     z.string().url(),
  alertKeywords:  z.array(z.string()).optional().default([]),
  intervalSeconds:z.number().int().min(30).max(3600).optional().default(60),
});

// ── GET /api/bid-monitors ─────────────────────────────────────────────────────
export async function GET() {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;
    const orgId = user.organizationId;
    if (!orgId) return NextResponse.json({ error: "Sem organização" }, { status: 400 });

    const monitors = await prisma.bidMonitor.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        bidMonitorEvent: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { id: true, createdAt: true, eventType: true, messages: true, keywords: true },
        },
      },
    });

    // O frontend consome `events[]` — renomeia a relação do Prisma
    const shaped = monitors.map(({ bidMonitorEvent, ...m }) => ({
      ...m,
      events: bidMonitorEvent,
    }));

    return NextResponse.json(shaped);
  } catch (err) {
    logger.error({ err }, "[bid-monitors] GET erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

// ── POST /api/bid-monitors ────────────────────────────────────────────────────
export async function POST(request: Request) {
  try {
    const [user, err] = await requirePermission("canCreateBids");
    if (err) return err;
    const orgId = user.organizationId;
    if (!orgId) return NextResponse.json({ error: "Sem organização" }, { status: 400 });

    const body = createSchema.parse(await request.json());
    const sessionId = extractSessionId(body.sessionUrl, body.platform) ?? undefined;

    const monitor = await prisma.bidMonitor.create({
      data: {
        organizationId:  orgId,
        label:           body.label,
        platform:        body.platform,
        sessionUrl:      body.sessionUrl,
        sessionId,
        alertKeywords:   body.alertKeywords,
        intervalSeconds: body.intervalSeconds,
      },
    });

    return NextResponse.json(monitor, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) return NextResponse.json({ error: err.errors }, { status: 422 });
    logger.error({ err }, "[bid-monitors] POST erro");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

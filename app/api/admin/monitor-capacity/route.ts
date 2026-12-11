/**
 * GET  /api/admin/monitor-capacity — retorna config + logs recentes
 * PATCH /api/admin/monitor-capacity — atualiza thresholds e alertEmails
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";
import { z } from "zod";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";

const PatchSchema = z.object({
  warnThreshold:     z.number().int().min(1).optional(),
  criticalThreshold: z.number().int().min(1).optional(),
  maxBatchSize:      z.number().int().min(1).max(100).optional(),
  maxConcurrency:    z.number().int().min(1).max(20).optional(),
  alertEmails:       z.array(z.string().email()).optional(),
  heartbeatEnabled:  z.boolean().optional(),
  heartbeatUrl:      z.string().url().optional().or(z.literal("")),
});

export async function GET() {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  try {
    const [config, logs, totalActive] = await Promise.all([
      prisma.monitor_capacity_config.findFirst(),
      prisma.monitorCapacityLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 60,  // última hora (1 req/min)
      }),
      prisma.bidMonitor.count({ where: { isActive: true } }),
    ]);

    return NextResponse.json({ config, logs, totalActive });
  } catch (err) {
    logger.error({ err }, "[monitor-capacity] GET error");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success)
    return NextResponse.json({ error: parsed.error.issues }, { status: 422 });

  try {
    const existing = await prisma.monitor_capacity_config.findFirst();
    let config;
    if (existing) {
      config = await prisma.monitor_capacity_config.update({
        where: { id: existing.id },
        data: parsed.data,
      });
    } else {
      config = await prisma.monitor_capacity_config.create({
        data: { id: "default", ...parsed.data } as any,
      });
    }
    return NextResponse.json({ config });
  } catch (err) {
    logger.error({ err }, "[monitor-capacity] PATCH error");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

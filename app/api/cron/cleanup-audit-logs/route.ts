import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { checkCronAuth } from "@/lib/cron-auth";

export const runtime = "nodejs";

/**
 * POST /api/cron/cleanup-audit-logs
 *
 * Remove audit logs com mais de 90 dias para evitar crescimento ilimitado
 * da tabela AuditLog e manter performance das queries.
 *
 * Configuração recomendada (crontab / Vercel Cron / Railway):
 *   0 3 * * 0   (domingo às 03h)
 *
 * Requer header: Authorization: Bearer <CRON_SECRET>
 */
export async function POST(request: Request) { return GET(request); }
export async function GET(request: Request) {
  const authError = checkCronAuth(request);
  if (authError) return authError;

  const retentionDays = parseInt(process.env.AUDIT_LOG_RETENTION_DAYS ?? "90", 10);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - retentionDays);

  try {
    const result = await prisma.auditLog.deleteMany({
      where: {
        createdAt: { lt: cutoff },
      },
    });

    logger.info(
      { deleted: result.count, cutoff: cutoff.toISOString(), retentionDays },
      "[cron/cleanup-audit-logs] concluído"
    );

    return NextResponse.json({
      ok: true,
      deleted: result.count,
      cutoff: cutoff.toISOString(),
      retentionDays,
    });
  } catch (err) {
    logger.error({ err }, "[cron/cleanup-audit-logs] erro ao limpar logs");
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}

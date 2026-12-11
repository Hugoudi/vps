import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { getPncpCache } from "@/lib/pncp-cache";

export const runtime = "nodejs";

/**
 * GET /api/health
 *
 * Endpoint de saúde para load balancers, uptime monitors e readiness probes.
 * - Retorna 200 quando banco de dados está acessível.
 * - Retorna 503 quando qualquer dependência crítica está fora.
 *
 * Não requer autenticação — acessível sem token (configurado no middleware).
 */
export async function GET() {
  const start = Date.now();
  const checks: Record<string, { ok: boolean; latencyMs?: number; error?: string }> = {};

  // ── Banco de dados ───────────────────────────────────────────────────────
  try {
    const t = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    checks.database = { ok: true, latencyMs: Date.now() - t };
  } catch (err) {
    checks.database = { ok: false, error: err instanceof Error ? err.message : "unknown" };
    logger.error({ err }, "[health] database check failed");
  }

  // ── Redis ────────────────────────────────────────────────────────────────
  if (process.env.UPSTASH_REDIS_REST_URL) {
    try {
      const t = Date.now();
      await getPncpCache("__health_probe__");
      checks.redis = { ok: true, latencyMs: Date.now() - t };
    } catch (err) {
      checks.redis = { ok: false, error: err instanceof Error ? err.message : "unknown" };
      logger.error({ err }, "[health] redis check failed");
    }
  }

  const allOk = Object.values(checks).every((c) => c.ok);

  return NextResponse.json(
    {
      status: allOk ? "ok" : "degraded",
      uptime: Math.floor(process.uptime()),
      totalMs: Date.now() - start,
      timestamp: new Date().toISOString(),
      version: process.env.npm_package_version ?? "unknown",
      env: process.env.NODE_ENV,
      checks,
    },
    { status: allOk ? 200 : 503 }
  );
}

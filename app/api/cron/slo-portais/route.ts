/**
 * POST /api/cron/slo-portais
 *
 * Verificação contínua de SLO do monitoramento de portais para uso com Vercel Cron.
 *
 * - Valida taxa de sucesso recente (24h por padrão)
 * - Retorna 200 quando saudável
 * - Retorna 503 quando degradado
 * - Opcional: envia alerta para ALERT_WEBHOOK_URL
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { checkCronAuth } from "@/lib/cron-auth"

export const runtime = "nodejs"
export const maxDuration = 60

async function sendWebhookAlert(message: string): Promise<boolean> {
  const webhook = process.env.ALERT_WEBHOOK_URL
  if (!webhook) return false

  try {
    const r = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: message }),
      signal: AbortSignal.timeout(8_000),
    })
    return r.ok
  } catch {
    return false
  }
}

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  const lookbackHours = Number(process.env.SLO_LOOKBACK_HOURS ?? "24")
  const minSuccessRate = Number(process.env.SLO_MIN_SUCCESS_RATE ?? "0.85")

  const since = new Date(Date.now() - lookbackHours * 60 * 60 * 1000)

  const rows = await prisma.portalScraperConfig.findMany({
    where: { isActive: true },
    select: { lastScrapedAt: true, lastError: true },
  })

  const total = rows.length
  const successful = rows.filter((r) => r.lastScrapedAt && r.lastScrapedAt >= since && !r.lastError).length
  const withError = rows.filter((r) => Boolean(r.lastError)).length

  const successRate = total > 0 ? successful / total : 0
  const ok = successRate >= minSuccessRate

  const payload = {
    ok,
    timestamp: new Date().toISOString(),
    total,
    successful,
    withError,
    successRate,
    lookbackHours,
    minSuccessRate,
  }

  if (!ok) {
    await sendWebhookAlert(
      `[SLO] Monitoramento degradado: successRate=${(successRate * 100).toFixed(1)}% (min ${(minSuccessRate * 100).toFixed(0)}%), total=${total}, erro=${withError}`
    )
  }

  return NextResponse.json(payload)
}

/**
 * POST /api/cron/outreach-followup
 *
 * Wrapper da lógica em lib/outreach-followup.ts (runOutreachFollowup).
 * A execução real roda LOCAL via pipeline/followup.ts — esta rota fica
 * como fallback manual.
 *
 * Cadência:
 *   Step 1 (D1)  — Email inicial com contrato real (disparado por enviar-emails)
 *   Step 2 (D4)  — Cumpre promessa: entrega editais do segmento
 *   Step 3 (D8)  — Prova social: concorrente ganhando
 *   Step 4 (D14) — Urgência: editais fechando esta semana
 *   Step 5 (D21) — Breakup: "devo parar de te avisar?"
 */

import { NextResponse } from "next/server";
import { runOutreachFollowup } from "@/lib/outreach-followup";
import { checkCronAuth } from "@/lib/cron-auth";
import { logger } from "@/lib/logger";

export const runtime     = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) { return GET(request); }
export async function GET(request: Request) {
  const authError = checkCronAuth(request);
  if (authError) return authError;

  // Reativado na VPS (dez/2026): a cadência D4–D21 roda aqui via crontab
  // local (run-cron.sh outreach-followup). O pipeline/followup.ts era o
  // executor quando a app rodava na Vercel + worker Windows; morreu na
  // migração e deixou ~5.6k sequências paradas no step 2.
  const maxParam = parseInt(new URL(request.url).searchParams.get("max") ?? "100", 10);
  const maxPerRun = Math.min(300, Math.max(1, isNaN(maxParam) ? 100 : maxParam));

  try {
    const result = await runOutreachFollowup({ maxPerRun });
    return NextResponse.json(result);
  } catch (error: unknown) {
    logger.error({ err: error }, "[outreach-followup] Erro");
    return NextResponse.json(
      { error: "Erro interno", detail: (error as Error)?.message ?? String(error) },
      { status: 500 }
    );
  }
}

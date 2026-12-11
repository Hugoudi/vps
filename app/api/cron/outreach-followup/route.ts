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

  // DESABILITADO na Vercel — follow-ups rodam localmente via
  // pipeline/followup.ts (agendado no Task Scheduler). O check de
  // conversão em lib/outreach-followup.ts agora cobre também contas
  // deletadas via FunnelEvent; para religar aqui, remova este return.
  return NextResponse.json({ ok: true, disabled: true, enviados: 0, msg: "outreach-followup roda local (pipeline/followup.ts)" });

  try {
    const result = await runOutreachFollowup();
    return NextResponse.json(result);
  } catch (error: unknown) {
    logger.error({ err: error }, "[outreach-followup] Erro");
    return NextResponse.json(
      { error: "Erro interno", detail: (error as Error)?.message ?? String(error) },
      { status: 500 }
    );
  }
}

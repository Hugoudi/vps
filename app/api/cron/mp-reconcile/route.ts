/**
 * GET/POST /api/cron/mp-reconcile
 *
 * Reconciliação diária de pagamentos: consulta pagamentos aprovados no
 * Mercado Pago (últimos 7 dias) e ativa orgs cujo webhook não refletiu.
 * Chão garantido do "pagou e não ativou".
 *
 * Autorizado por Bearer CRON_SECRET.
 */
import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@/lib/cron-auth";
import { reconcileMpPayments } from "@/lib/mp-reconcile";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  try {
    const result = await reconcileMpPayments({ days: 7 });
    if (result.reconciled.length > 0 || result.orphans.length > 0) {
      logger.warn(result, "[cron/mp-reconcile] divergências encontradas");
    }
    return NextResponse.json(result);
  } catch (e: any) {
    logger.error({ e: e?.message }, "[cron/mp-reconcile] falhou");
    return NextResponse.json({ ok: false, error: e?.message }, { status: 500 });
  }
}

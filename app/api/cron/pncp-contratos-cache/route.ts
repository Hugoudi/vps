/**
 * GET /api/cron/pncp-contratos-cache
 *
 * Baixa TODOS os contratos do dia do PNCP e armazena em PncpContratoCache.
 * Roda diariamente às 07h30 (após o PNCP publicar os dados do dia anterior).
 *
 * Suporta backfill via query param: ?data=YYYY-MM-DD
 * Protegido por CRON_SECRET.
 *
 * Lógica em lib/pncp-sync-contratos.ts — compartilhada com o pipeline local
 * (scripts/pipeline-diario.ts), que roda sem o limite de tempo do Vercel.
 */

import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@/lib/cron-auth";
import { syncPncpContratos } from "@/lib/pncp-sync-contratos";

export const runtime     = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  const dataParam = req.nextUrl.searchParams.get("data");
  const dataAlvo  = dataParam
    ? dataParam
    : new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10); // ontem

  const result = await syncPncpContratos(dataAlvo, {
    timeBudgetMs: 280_000, // 4.7min (maxDuration=300s, deixa 20s de margem)
    skipEnrich:   req.nextUrl.searchParams.get("skipEnrich") === "1",
  });

  if (!result.ok && !result.totalRegistros) {
    return NextResponse.json({ error: result.msg ?? "Falha no sync" }, { status: 502 });
  }
  return NextResponse.json(result);
}

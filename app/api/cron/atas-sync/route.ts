/**
 * GET /api/cron/atas-sync
 *
 * Sync diário de ATAs de Registro de Preços do PNCP — o tipo de registro
 * com maior justificativa de assinatura (saldo consumido por caronas,
 * aditivos e vigência exigem monitoramento contínuo).
 *
 * Faz loop de páginas do dia anterior até esgotar ou atingir o budget de
 * tempo da função. Protegido por CRON_SECRET.
 */

import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@/lib/cron-auth";
import { syncAtasPagina } from "@/lib/pncp-sync-atas";
import { getYesterdayBrasil } from "@/lib/utils";
import { logger } from "@/lib/logger";

export const runtime     = "nodejs";
export const maxDuration = 300;

const TIME_BUDGET_MS = 260_000;

export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  const dataStr =
    req.nextUrl.searchParams.get("data") ?? getYesterdayBrasil();
  const t0 = Date.now();

  let pagina = 1;
  let saved = 0;
  let fornecedoresExtraidos = 0;
  let totalRegistros = 0;
  let totalPaginas = 0;
  let incompleto = false;
  let erro: string | undefined;

  for (;;) {
    const r = await syncAtasPagina(dataStr, pagina);
    if (r.erro) {
      erro = r.erro;
      incompleto = true;
      break;
    }
    saved += r.saved;
    fornecedoresExtraidos += r.fornecedoresExtraidos;
    totalRegistros = r.totalRegistros;
    totalPaginas = r.totalPaginas;
    if (r.paginasRestantes === 0) break;
    pagina++;
    if (Date.now() - t0 > TIME_BUDGET_MS) {
      incompleto = true;
      break;
    }
  }

  const result = {
    ok: !erro,
    data: dataStr,
    saved,
    fornecedoresExtraidos,
    totalRegistros,
    paginasProcessadas: pagina,
    totalPaginas,
    incompleto,
    ...(erro ? { erro } : {}),
    ms: Date.now() - t0,
  };
  logger.info(result, "[atas-sync] concluído");
  return NextResponse.json(result);
}

export async function POST(req: NextRequest) { return GET(req); }

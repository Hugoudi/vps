/**
 * POST /api/licitantes/prospeccao-pncp/sync-atas
 *
 * Busca UMA página de ATAs de Registro de Preços do PNCP para uma data e
 * extrai os fornecedores vencedores (via itens/resultados da compra vinculada).
 * Salva no PncpContratoCache com tipoContratoId = 99 (Ata de Registro de Preços).
 *
 * A lógica vive em lib/pncp-sync-atas.ts — também usada pelo cron diário
 * /api/cron/atas-sync.
 *
 * Body: { data?: string, pagina?: number }
 * Retorna: { saved, totalRegistros, totalPaginas, pagina, paginasRestantes, fornecedoresExtraidos }
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { syncAtasPagina } from "@/lib/pncp-sync-atas";
import { getYesterdayBrasil } from "@/lib/utils";

export const runtime     = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  const body    = await req.json().catch(() => ({}));
  const dataStr = (body.data as string | undefined) ?? getYesterdayBrasil();
  const pagina  = Math.max(1, parseInt(body.pagina ?? "1") || 1);

  return NextResponse.json(await syncAtasPagina(dataStr, pagina));
}

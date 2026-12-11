/**
 * POST /api/licitantes/prospeccao-pncp/enviar-emails
 *
 * Envia emails de parabéns para fornecedores homologados em contratos de uma data.
 * Usa os dados enriquecidos (email do CNPJ ou email extraído do PDF).
 *
 * Body JSON:
 *   {
 *     data?: string,        // YYYY-MM-DD; padrão = ontem
 *     limite?: number,       // máx contratos a enviar (padrão: 50)
 *     teste?: boolean        // se true, envia só 1 email e retorna preview
 *   }
 *
 * Retorna: { enviados, falhas, preview?, detalhes: [] }
 *
 * A lógica de envio mora em @/lib/prospeccao-envio (compartilhada com o
 * cron /api/cron/prospeccao-diaria).
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { runProspeccaoEnvio } from "@/lib/prospeccao-envio";
import { isMarketingEmailEnabled } from "@/lib/email-marketing";

export const runtime     = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  if (!isMarketingEmailEnabled()) {
    return NextResponse.json(
      { error: "Envio de prospecção desabilitado (EMAIL_MARKETING_ENABLED)" },
      { status: 403 },
    );
  }

  const body = await req.json().catch(() => ({}));
  // Envio manual sem campanha caía no fallback "upgrade_pro" — nome que
  // mistura outreach frio com campanha de upgrade no relatório de funil.
  const campanha = body.campanha ?? `homologacao_manual_${
    Array.isArray(body.tipos) && body.tipos.length ? body.tipos.join("-") : "todos"
  }`;
  const result = await runProspeccaoEnvio({ ...body, campanha });
  return NextResponse.json(result);
}

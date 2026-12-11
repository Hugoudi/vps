/**
 * GET /api/licitantes/prospeccao-pncp/backfill-status
 *
 * Retorna o progresso do backfill histórico:
 * quantos dias dos últimos JANELA_DIAS já têm dados no banco.
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

const JANELA_DIAS = 365;

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  const desde = new Date(Date.now() - JANELA_DIAS * 24 * 60 * 60 * 1000);

  const incluirDatas = req.nextUrl.searchParams.get("datas") === "1";

  const [rows, totalRegistros] = await Promise.all([
    prisma.pncpContratoCache.findMany({
      where:    { dataPublicacao: { gte: desde } },
      select:   { dataPublicacao: true },
      distinct: ["dataPublicacao"],
    }),
    prisma.pncpContratoCache.count({
      where: { dataPublicacao: { gte: desde } },
    }),
  ]);

  const datasComDadosSet = rows.map(r => r.dataPublicacao.toISOString().slice(0, 10));
  const diasComDados = datasComDadosSet.length;
  const pctCompleto  = Math.round((diasComDados / JANELA_DIAS) * 100);
  const estimativaHoras = Math.ceil((JANELA_DIAS - diasComDados) * 0.5);

  return NextResponse.json({
    janela:          JANELA_DIAS,
    diasComDados,
    diasAusentes:    JANELA_DIAS - diasComDados,
    pctCompleto:     Math.min(pctCompleto, 100),
    totalRegistros,
    estimativaHoras: estimativaHoras > 0 ? estimativaHoras : 0,
    ...(incluirDatas ? { datasComDados: datasComDadosSet } : {}),
  });
}

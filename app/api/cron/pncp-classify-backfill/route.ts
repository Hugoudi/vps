/**
 * GET /api/cron/pncp-classify-backfill
 *
 * Preenche os campos segmento, categoriaObjeto e faixaValor
 * para todos os registros de PncpContratoCache que ainda não têm classificação.
 * Processa em lotes de 500 para não travar a DB.
 *
 * Protegido por CRON_SECRET.
 * Pode ser chamado manualmente: /api/cron/pncp-classify-backfill?secret=XXX
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { classifyContrato } from "@/lib/classify-contrato";
import { checkCronAuth } from "@/lib/cron-auth";

export const runtime     = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  const BATCH = 500;
  let cursor: string | undefined;
  let processados = 0;
  let atualizados = 0;
  const inicio = Date.now();
  const MAX_MS = 270_000; // 4.5 minutos

  while (Date.now() - inicio < MAX_MS) {
    const rows = await prisma.pncpContratoCache.findMany({
      where: { segmento: null },
      select: { id: true, objeto: true, valorGlobal: true, cnaeFornecedor: true, cnaeDescricaoFornecedor: true },
      take: BATCH,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: { id: "asc" },
    });

    if (rows.length === 0) break;
    cursor = rows[rows.length - 1].id;

    // Classifica em memória e faz updates individuais em paralelo (lotes de 50)
    const updates = rows.map((r) => {
      const cls = classifyContrato({
        objeto:        r.objeto,
        valorGlobal:   r.valorGlobal,
        cnae:          r.cnaeFornecedor,
        cnaeDescricao: r.cnaeDescricaoFornecedor,
      });
      return prisma.pncpContratoCache.update({
        where: { id: r.id },
        data:  cls,
      }).then(() => { atualizados++; }).catch(() => {});
    });

    // Processa em sub-lotes de 50 paralelos
    for (let i = 0; i < updates.length; i += 50) {
      await Promise.all(updates.slice(i, i + 50));
    }
    processados += rows.length;
  }

  const pendentes = await prisma.pncpContratoCache.count({ where: { segmento: null } });

  return NextResponse.json({
    ok: true,
    processados,
    atualizados,
    pendentes,
    duracao: `${((Date.now() - inicio) / 1000).toFixed(1)}s`,
  });
}

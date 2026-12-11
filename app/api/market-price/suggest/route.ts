/**
 * GET /api/market-price/suggest?q=descricao&limit=5
 *
 * Retorna estatísticas de preço de mercado para uma descrição de item.
 * Busca fuzzy por ILIKE no campo descricao da tabela MarketPrice.
 * Fonte proprietária — cresce com cada proposta e ATA registrada.
 */

import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
const { sql } = Prisma as any;
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewProposals");
  if (err) return err;

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  if (q.length < 3) {
    return NextResponse.json({ count: 0, min: null, max: null, avg: null, samples: [] });
  }

  // Palavras-chave da descrição para busca ILIKE no Postgres
  const terms = q
    .split(/\s+/)
    .filter((t) => t.length >= 3)
    .slice(0, 5); // max 5 termos

  if (!terms.length) {
    return NextResponse.json({ count: 0, min: null, max: null, avg: null, samples: [] });
  }

  // Monta WHERE parametrizado com Prisma.sql — 100% seguro contra SQL injection
  const conditions = terms.map((t) => sql`"descricao" ILIKE ${`%${t}%`}`);
  const whereExpr = conditions.reduce((a, b) => sql`${a} AND ${b}`);

  // Busca as estatísticas e até 5 amostras em paralelo
  const [statsRows, sampleRows] = await Promise.all([
    prisma.$queryRaw<{ count: bigint; min: number; max: number; avg: number }[]>`
      SELECT COUNT(*)::bigint AS count, MIN("valorUnitario") AS min, MAX("valorUnitario") AS max, AVG("valorUnitario") AS avg
      FROM "MarketPrice"
      WHERE ${whereExpr}`,
    prisma.$queryRaw<{ valorUnitario: number; source: string; orgao: string | null; createdAt: Date }[]>`
      SELECT "valorUnitario", "source", "orgao", "createdAt"
      FROM "MarketPrice"
      WHERE ${whereExpr}
      ORDER BY "createdAt" DESC
      LIMIT 5`,
  ]);

  const stats = statsRows[0];
  const count = Number(stats?.count ?? 0);

  if (count === 0) {
    return NextResponse.json({ count: 0, min: null, max: null, avg: null, samples: [] });
  }

  // percentil 25 e 75 (só se houver >= 4 registros)
  let p25: number | null = null;
  let p75: number | null = null;
  if (count >= 4) {
    const pRows = await prisma.$queryRaw<{ p25: number; p75: number }[]>`
      SELECT
        PERCENTILE_CONT(0.25) WITHIN GROUP (ORDER BY "valorUnitario") AS p25,
        PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY "valorUnitario") AS p75
      FROM "MarketPrice"
      WHERE ${whereExpr}`;
    p25 = pRows[0]?.p25 ?? null;
    p75 = pRows[0]?.p75 ?? null;
  }

  return NextResponse.json({
    count,
    min: stats.min,
    max: stats.max,
    avg: stats.avg ? Math.round(stats.avg * 100) / 100 : null,
    p25: p25 ? Math.round(p25 * 100) / 100 : null,
    p75: p75 ? Math.round(p75 * 100) / 100 : null,
    samples: sampleRows.map((r) => ({
      valorUnitario: r.valorUnitario,
      source: r.source,
      orgao: r.orgao,
      createdAt: r.createdAt,
    })),
  });
}

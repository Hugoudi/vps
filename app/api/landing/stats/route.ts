import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

// Cache em memória para evitar chamadas repetidas ao PNCP (válido por 1h)
let _cache: { ts: number; bilhoes: number } | null = null;
const CACHE_TTL = 60 * 60 * 1000;

// Valor médio por contrato PNCP (base histórica ~R$480k)
const AVG_CONTRACT_VALUE = 480_000;

export async function GET() {
  try {
    const now = new Date();
    const year = now.getFullYear();
    const start = new Date(year, 0, 1);
    const end   = new Date(year + 1, 0, 1);

    // 1. Tenta dados locais (empenhos registrados na plataforma)
    const agg = await prisma.commitmentItem.aggregate({
      _sum: { valorTotal: true },
      where: { commitment: { createdAt: { gte: start, lt: end } } },
    });
    const localTotal = agg._sum.valorTotal ?? 0;
    if (localTotal > 0) {
      return NextResponse.json({
        year,
        negociadoBilhoes: localTotal / 1_000_000_000,
        source: "local",
      });
    }

    // 2. Cache válido
    if (_cache && Date.now() - _cache.ts < CACHE_TTL) {
      return NextResponse.json({ year, negociadoBilhoes: _cache.bilhoes, source: "pncp_cache" });
    }

    // 3. Busca totalRegistros no PNCP para o ano corrente
    const startStr = `${year}0101`;
    const endStr   = now.toISOString().slice(0, 10).replace(/-/g, "");
    const url = `https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao?dataInicial=${startStr}&dataFinal=${endStr}&pagina=1&tamanhoPagina=1`;

    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(6000),
    });

    if (res.ok) {
      const data = await res.json();
      const totalRegistros: number = data.totalRegistros ?? 0;
      const bilhoes = (totalRegistros * AVG_CONTRACT_VALUE) / 1_000_000_000;
      _cache = { ts: Date.now(), bilhoes };
      return NextResponse.json({ year, negociadoBilhoes: bilhoes, totalRegistros, source: "pncp" });
    }
  } catch {
    // fallthrough para fallback
  }

  // 4. Fallback estático (estimativa conservadora Jan–Abr 2026)
  const year = new Date().getFullYear();
  return NextResponse.json({ year, negociadoBilhoes: 58.4, source: "fallback" });
}


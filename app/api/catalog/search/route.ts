/**
 * app/api/catalog/search/route.ts
 *
 * API de busca no catálogo central de licitações.
 * Consulta instantânea (ms) — não faz scraping ao vivo.
 *
 * GET /api/catalog/search?q=pregão+TI&uf=SP&apenasAbertas=1&page=1&pageSize=50
 */

import { NextRequest, NextResponse } from "next/server";
import { searchCatalog, getCatalogStats, type SearchFilters } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);

    const filters: SearchFilters = {
      q: searchParams.get("q") || undefined,
      tipo: searchParams.get("tipo") || undefined,
      uf: searchParams.get("uf") || undefined,
      orgao: searchParams.get("orgao") || undefined,
      modalidade: searchParams.get("modalidade") || undefined,
      fonte: searchParams.get("fonte") || undefined,
      situacao: searchParams.get("situacao") || undefined,
      fornecedor: searchParams.get("fornecedor") || undefined,
      valorMin: searchParams.get("valorMin") ? parseFloat(searchParams.get("valorMin")!) : undefined,
      valorMax: searchParams.get("valorMax") ? parseFloat(searchParams.get("valorMax")!) : undefined,
      dataPubInicial: searchParams.get("dataPubInicial") || undefined,
      dataPubFinal: searchParams.get("dataPubFinal") || undefined,
      dataEncInicial: searchParams.get("dataEncInicial") || undefined,
      dataEncFinal: searchParams.get("dataEncFinal") || undefined,
      apenasAbertas: searchParams.get("apenasAbertas") === "1",
      page: searchParams.get("page") ? parseInt(searchParams.get("page")!) : 1,
      pageSize: searchParams.get("pageSize") ? parseInt(searchParams.get("pageSize")!) : 50,
      sortBy: (searchParams.get("sortBy") as SearchFilters["sortBy"]) || "dataPublicacao",
    };

    // Se não tem nenhum filtro, retorna stats + últimas licitações
    if (!filters.q && !filters.uf && !filters.orgao && !filters.apenasAbertas && !filters.fonte && !filters.tipo) {
      const [stats, result] = await Promise.all([
        getCatalogStats(),
        searchCatalog({ ...filters, apenasAbertas: true, pageSize: 20 }),
      ]);
      return NextResponse.json({ ok: true, stats, ...result });
    }

    const result = await searchCatalog(filters);

    return NextResponse.json({ ok: true, ...result });
  } catch (err: any) {
    console.error("[catalog/search] Erro:", err);
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}

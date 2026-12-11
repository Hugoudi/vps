/**
 * app/api/catalog/fornecedor/route.ts
 *
 * Busca atas e empenhos de um fornecedor específico no PNCP.
 * Retorna instantaneamente — não precisa do cron.
 *
 * GET /api/catalog/fornecedor?cnpj=12345678000190
 * GET /api/catalog/fornecedor?cnpj=12345678000190&tipo=ATA
 * GET /api/catalog/fornecedor?cnpj=12345678000190&dias=365
 */

import { NextRequest, NextResponse } from "next/server";
import { ingestAtasPorFornecedor } from "@/lib/catalog-atas";
import { ingestEmpenhosPorFornecedor } from "@/lib/catalog-empenhos";
import { searchCatalog } from "@/lib/catalog";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const cnpj = searchParams.get("cnpj");
    const tipo = searchParams.get("tipo"); // ATA, EMPENHO, CONTRATO, ou vazio = ambos
    const dias = searchParams.get("dias") ? parseInt(searchParams.get("dias")!) : 365;

    if (!cnpj) {
      return NextResponse.json(
        { ok: false, error: "CNPJ é obrigatório. Use ?cnpj=12345678000190" },
        { status: 400 },
      );
    }

    const cnpjLimpo = cnpj.replace(/\D/g, "");
    if (cnpjLimpo.length !== 14) {
      return NextResponse.json(
        { ok: false, error: "CNPJ deve ter 14 dígitos" },
        { status: 400 },
      );
    }

    // Busca no PNCP por fornecedor e ingesta no catálogo
    const resultados: any = {};

    if (!tipo || tipo === "ATA") {
      const r = await ingestAtasPorFornecedor(cnpjLimpo, dias);
      resultados.atas = r;
    }

    if (!tipo || tipo === "EMPENHO" || tipo === "CONTRATO") {
      const r = await ingestEmpenhosPorFornecedor(cnpjLimpo, dias);
      resultados.empenhos = r;
    }

    // Busca no catálogo (agora atualizado com os dados do PNCP)
    const [atasResult, empenhosResult] = await Promise.all([
      !tipo || tipo === "ATA"
        ? searchCatalog({ fornecedor: cnpjLimpo, tipo: "ATA", pageSize: 100, sortBy: "dataPublicacao" })
        : Promise.resolve({ results: [], total: 0, page: 1, pageSize: 100, totalPages: 0 }),
      !tipo || tipo === "EMPENHO" || tipo === "CONTRATO"
        ? searchCatalog({ fornecedor: cnpjLimpo, pageSize: 100, sortBy: "dataPublicacao" })
        : Promise.resolve({ results: [], total: 0, page: 1, pageSize: 100, totalPages: 0 }),
    ]);

    return NextResponse.json({
      ok: true,
      cnpj: cnpjLimpo,
      coletado: resultados,
      atas: atasResult,
      empenhos: empenhosResult,
    });
  } catch (err: any) {
    console.error("[catalog/fornecedor] Erro:", err);
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}

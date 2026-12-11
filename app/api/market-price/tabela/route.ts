/**
 * GET /api/market-price/tabela?q=notebook&uf=RO&limit=200
 *
 * Retorna tabela flat de contratos reais do PNCP com:
 *   produto | marca | modelo | valor | uf | orgao | data
 *
 * Fonte: PncpContractDetail (valores reais pós-homologação)
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { extractMarcaModelo } from "@/lib/pncp";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewProposals");
  if (err) return err;

  const q     = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const uf    = (req.nextUrl.searchParams.get("uf") ?? "").trim().toUpperCase();
  const limit = Math.min(500, Math.max(10, parseInt(req.nextUrl.searchParams.get("limit") ?? "200", 10)));

  if (q.length < 2)
    return NextResponse.json({ error: "Informe um termo (mínimo 2 caracteres)" }, { status: 400 });

  const rows = await prisma.pncpContractDetail.findMany({
    where: {
      AND: [
        { objeto: { contains: q, mode: "insensitive" } },
        ...(uf ? [{ uf }] : []),
        { valor: { not: null } },
      ],
    },
    orderBy: { dataAssinatura: "desc" },
    take: limit,
    select: {
      numeroControle: true,
      objeto: true,
      valor: true,
      uf: true,
      nomeOrgao: true,
      nomeFornecedor: true,
      dataAssinatura: true,
    },
  });

  const itens = rows.map((r) => {
    const { marca, modelo } = extractMarcaModelo(r.objeto ?? "");
    return {
      produto:        q.charAt(0).toUpperCase() + q.slice(1).toLowerCase(),
      marca:          marca ?? "—",
      modelo:         modelo ?? "—",
      valor:          r.valor,
      uf:             r.uf ?? "—",
      orgao:          r.nomeOrgao ?? "—",
      fornecedor:     r.nomeFornecedor ?? "—",
      data:           r.dataAssinatura ? r.dataAssinatura.slice(0, 10) : "—",
      numeroControle: r.numeroControle,
    };
  });

  // Estatísticas agregadas
  const comMarca  = itens.filter(i => i.marca !== "—");
  const valores   = itens.map(i => i.valor ?? 0).filter(v => v > 0);
  const valMedio  = valores.length ? valores.reduce((a, b) => a + b, 0) / valores.length : 0;
  const valMin    = valores.length ? Math.min(...valores) : 0;
  const valMax    = valores.length ? Math.max(...valores) : 0;

  // Top marcas
  const marcaMap = new Map<string, { ocorrencias: number; somaValor: number }>();
  for (const i of comMarca) {
    if (!marcaMap.has(i.marca)) marcaMap.set(i.marca, { ocorrencias: 0, somaValor: 0 });
    const m = marcaMap.get(i.marca)!;
    m.ocorrencias++;
    m.somaValor += i.valor ?? 0;
  }
  const topMarcas = Array.from(marcaMap.entries())
    .map(([marca, d]) => ({
      marca,
      ocorrencias: d.ocorrencias,
      valorMedio: Math.round(d.somaValor / d.ocorrencias),
    }))
    .sort((a, b) => b.ocorrencias - a.ocorrencias)
    .slice(0, 10);

  return NextResponse.json({
    q, uf: uf || "Todas",
    total: itens.length,
    comMarca: comMarca.length,
    stats: {
      valorMedio:  Math.round(valMedio),
      valorMinimo: Math.round(valMin),
      valorMaximo: Math.round(valMax),
    },
    topMarcas,
    itens,
  });
}

/**
 * GET /api/licitantes/search?q=&uf=&limit=
 *
 * Busca empresas licitantes a partir de dois lugares:
 * 1. PncpContractDetail (cache interno — instantâneo)
 * 2. Enriquecimento Receita Federal (CNPJ.ws) quando um CNPJ exato é informado
 *
 * Usado para adicionar prospectos à lista de marketing.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

async function enrichCnpj(cnpj: string) {
  try {
    const res = await fetch(`https://publica.cnpj.ws/cnpj/${cnpj}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  const q     = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const uf    = (req.nextUrl.searchParams.get("uf") ?? "").trim().toUpperCase();
  const limit = Math.min(50, parseInt(req.nextUrl.searchParams.get("limit") ?? "20") || 20);

  if (q.length < 2) {
    return NextResponse.json({ error: "Informe ao menos 2 caracteres" }, { status: 400 });
  }

  const isCnpj = /^\d{14}$/.test(q.replace(/\D/g, ""));
  const cnpjClean = q.replace(/\D/g, "");

  // ── 1. Busca no cache interno (PncpContractDetail) ────────────────────────
  const whereClause: any = isCnpj
    ? { cnpjFornecedor: cnpjClean }
    : {
        OR: [
          { nomeFornecedor: { contains: q, mode: "insensitive" } },
          ...(uf ? [] : []),
        ],
        ...(uf ? { uf } : {}),
      };

  const raw = await prisma.pncpContractDetail.groupBy({
    by: ["cnpjFornecedor", "nomeFornecedor", "uf"],
    where: {
      cnpjFornecedor: isCnpj ? cnpjClean : { not: null },
      nomeFornecedor: isCnpj ? { not: null } : { contains: q, mode: "insensitive" },
      ...(uf ? { uf } : {}),
    },
    _count: { _all: true },
    _sum: { valor: true },
    _max: { dataAssinatura: true },
    orderBy: { _count: { cnpjFornecedor: "desc" } },
    take: limit,
  });

  const resultados = raw
    .filter((r) => r.cnpjFornecedor && r.nomeFornecedor)
    .map((r) => ({
      cnpj:          r.cnpjFornecedor!,
      nome:          r.nomeFornecedor!,
      uf:            r.uf,
      totalContratos: r._count._all,
      valorTotal:    r._sum.valor ?? 0,
      ultimoContrato: r._max.dataAssinatura ?? null,
      fonte:         "cache_interno",
    }));

  // ── 2. Se é CNPJ exato, enriquece com Receita Federal ────────────────────
  let receita: any = null;
  if (isCnpj && cnpjClean.length === 14) {
    receita = await enrichCnpj(cnpjClean);
  }

  return NextResponse.json({
    total: resultados.length,
    resultados,
    receita: receita
      ? {
          cnpj:           receita.cnpj?.numero ?? cnpjClean,
          nome:           receita.razao_social ?? null,
          nomeFantasia:   receita.estabelecimento?.nome_fantasia ?? null,
          email:          receita.estabelecimento?.email ?? null,
          telefone:       receita.estabelecimento?.ddd1
                            ? `(${receita.estabelecimento.ddd1}) ${receita.estabelecimento.telefone1}`
                            : null,
          uf:             receita.estabelecimento?.estado?.sigla ?? null,
          municipio:      receita.estabelecimento?.cidade?.nome ?? null,
          cep:            receita.estabelecimento?.cep ?? null,
          cnae:           receita.estabelecimento?.atividade_principal?.subclasse ?? null,
          cnaeDescricao:  receita.estabelecimento?.atividade_principal?.descricao ?? null,
          porte:          receita.porte?.descricao ?? null,
          capitalSocial:  receita.capital_social ? parseFloat(receita.capital_social) : null,
          dataAbertura:   receita.estabelecimento?.data_inicio_atividade ?? null,
          simplesNacional: receita.simples?.simples === "Sim",
          socios:         receita.socios?.map((s: any) => ({
                            nome: s.nome,
                            tipo: s.tipo,
                            qualificacao: s.qualificacao_socio?.descricao ?? null,
                          })) ?? [],
        }
      : null,
  });
}

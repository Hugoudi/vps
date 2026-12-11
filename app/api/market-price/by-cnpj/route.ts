/**
 * GET /api/market-price/by-cnpj?cnpj=12345678901234
 *
 * Pesquisa histórico de um fornecedor pelo CNPJ.
 * Fontes:
 *   1. PNCP Search API — contratos onde o CNPJ aparece como fornecedor
 *   2. Banco interno MarketPrice (complemento)
 *
 * A Search API (pncp.gov.br/api/search) é o único endpoint público do PNCP
 * que permite buscar contratos por CNPJ de fornecedor.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { getPncpCache, setPncpCache, byCnpjCacheKey, CACHE_TTL_6H } from "@/lib/pncp-cache";

export const runtime = "nodejs";
export const maxDuration = 30;

const PNCP_SEARCH = "https://pncp.gov.br/api/search/";
const PNCP_API    = "https://pncp.gov.br/api/pncp/v1";

function formatCnpj(cnpj: string) {
  return cnpj.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
}

async function searchContratosByCnpj(cnpj: string, pagina: number, tamPagina = 50): Promise<{ items: any[]; total: number }> {
  try {
    const params = new URLSearchParams({
      q: cnpj,
      tipos_documento: "contrato",
      ordenacao: "-data",
      pagina: String(pagina),
      tam_pagina: String(tamPagina),
    });
    const res = await fetch(`${PNCP_SEARCH}?${params}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return { items: [], total: 0 };
    const j = await res.json().catch(() => null);
    if (!j) return { items: [], total: 0 };
    return { items: j.items ?? [], total: j.total ?? j.count ?? 0 };
  } catch { return { items: [], total: 0 }; }
}


async function fetchEmpresaData(cnpj: string) {
  try {
    const res = await fetch(`https://publica.cnpj.ws/cnpj/${cnpj}`, {
      headers: { Accept: "application/json", "User-Agent": "LiciteAgora/1.0" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const d = await res.json().catch(() => null);
    if (!d) return null;
    const est = d.estabelecimento ?? {};
    return {
      razaoSocial: d.razao_social ?? null,
      nomeFantasia: est.nome_fantasia ?? null,
      porte: d.porte?.descricao ?? null,
      municipio: est.cidade?.nome ?? null,
      uf: est.estado?.sigla ?? null,
      situacao: est.situacao_cadastral ?? null,
      cnae: est.atividade_principal?.descricao ?? null,
      cep: est.cep ?? null,
      telefone: est.telefone1 ? `(${est.ddd1}) ${est.telefone1}` : null,
      email: est.email ?? null,
      capitalSocial: d.capital_social ?? null,
      dataAbertura: est.data_inicio_atividade ?? null,
      naturezaJuridica: d.natureza_juridica?.descricao ?? null,
    };
  } catch { return null; }
}

export async function GET(req: NextRequest) {
  const startTime = Date.now();
  const [, err] = await requirePermission("canViewProposals");
  if (err) return err;

  const cnpj = (req.nextUrl.searchParams.get("cnpj") ?? "").trim().replace(/\D/g, "");
  if (cnpj.length !== 14) {
    return NextResponse.json({ error: "CNPJ inválido (14 dígitos)" }, { status: 400 });
  }

  const cacheKey = byCnpjCacheKey(cnpj);
  const cached = await getPncpCache(cacheKey);
  if (cached) return NextResponse.json(cached);

  try {
    // Busca dados cadastrais + contratos via Search API + banco interno em paralelo
    const [firstPage, pricesInternal, empresaData] = await Promise.allSettled([
      searchContratosByCnpj(cnpj, 1),
      prisma.marketPrice.findMany({
        where: { cnpj },
        select: { descricao: true, valorUnitario: true, orgao: true, uf: true, ano: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
      fetchEmpresaData(cnpj),
    ]);

    const first = firstPage.status === "fulfilled" ? firstPage.value : { items: [], total: 0 };
    const prices = pricesInternal.status === "fulfilled" ? pricesInternal.value : [];
    const cadastro = empresaData.status === "fulfilled" ? empresaData.value : null;

    // Busca todas as páginas restantes em paralelo (max 10 páginas = 500 contratos)
    const totalPages = Math.min(Math.ceil(first.total / 50), 10);
    const extraResults = totalPages > 1
      ? await Promise.allSettled(Array.from({ length: totalPages - 1 }, (_, i) => searchContratosByCnpj(cnpj, i + 2)))
      : [];
    const allItems: any[] = [
      ...first.items,
      ...extraResults.flatMap(r => r.status === "fulfilled" ? r.value.items : []),
    ];

    // Agrega por UF direto dos itens da busca (sem buscar detalhes)
    const porUf = new Map<string, { count: number; valorTotal: number; orgaos: Set<string>; objetos: string[] }>();
    let totalValorPncp = 0;

    for (const item of allItems) {
      const uf = (item.uf ?? "BR").toUpperCase();
      const valor = Number(item.valor_global ?? 0);
      const orgao = (item.orgao_nome ?? "").slice(0, 60);
      const objeto = (item.description ?? item.title ?? "").slice(0, 80);
      if (!porUf.has(uf)) porUf.set(uf, { count: 0, valorTotal: 0, orgaos: new Set(), objetos: [] });
      const u = porUf.get(uf)!;
      u.count++;
      u.valorTotal += valor;
      if (orgao) u.orgaos.add(orgao);
      if (objeto && u.objetos.length < 3) u.objetos.push(objeto);
      totalValorPncp += valor;
    }

    // Banco interno por UF
    const porUfInterno = new Map<string, { count: number; items: any[] }>();
    let totalValorInterno = 0;
    for (const p of prices) {
      const uf = p.uf || "Desconhecido";
      if (!porUfInterno.has(uf)) porUfInterno.set(uf, { count: 0, items: [] });
      const u = porUfInterno.get(uf)!;
      u.count++;
      if (u.items.length < 3) u.items.push({ descricao: p.descricao, valor: p.valorUnitario, ano: p.ano });
      totalValorInterno += p.valorUnitario;
    }

    // Mescla regiões
    const allUfs = new Set([...porUf.keys(), ...porUfInterno.keys()]);
    const regioes = Array.from(allUfs).map((uf) => {
      const pncp = porUf.get(uf);
      const interno = porUfInterno.get(uf);
      return {
        uf,
        ocorrencias: (pncp?.count ?? 0) + (interno?.count ?? 0),
        orgaos: pncp ? Array.from(pncp.orgaos).slice(0, 3) : [],
        objetos: pncp?.objetos ?? [],
        samples: interno?.items ?? [],
      };
    }).sort((a, b) => b.ocorrencias - a.ocorrencias);

    // Contratos recentes direto dos itens da busca
    const licitacoesRecentes = allItems.slice(0, 50).map((item: any) => ({
      numeroControle: item.numero_controle_pncp ?? "-",
      orgao: (item.orgao_nome ?? "Órgão não identificado").slice(0, 80),
      objeto: (item.description ?? item.title ?? "").slice(0, 120),
      valor: Number(item.valor_global ?? 0),
      uf: (item.uf ?? "BR").toUpperCase(),
      data: item.data_assinatura ?? item.data_publicacao_pncp ?? null,
      modalidade: item.modalidade_nome ?? null,
      pncpUrl: (() => {
        const ctrl = item.numero_controle_pncp;
        if (!ctrl) return null;
        const m = ctrl.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
        return m ? `https://pncp.gov.br/app/contratos/${m[1]}/${m[3]}/${parseInt(m[2], 10)}` : null;
      })(),
    }));

    const totalOcorrencias = allItems.length + prices.length;
    const mediaValores = totalOcorrencias > 0
      ? Math.round(((totalValorPncp + totalValorInterno) / totalOcorrencias) * 100) / 100
      : null;

    const empresaFinal = cadastro;

    const result = {
      cnpj,
      cnpjFormatado: formatCnpj(cnpj),
      empresa: empresaFinal,
      totalOcorrencias,
      totalPncp: allItems.length,
      totalInterno: prices.length,
      regioes,
      licitacoesRecentes,
      mediaValores,
      fonte: allItems.length > 0
        ? `PNCP — ${first.total} contrato(s) encontrado(s)`
        : prices.length > 0 ? "Banco interno" : "Sem dados",
    };
    await setPncpCache(cacheKey, result, CACHE_TTL_6H);
    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message ?? "Erro ao buscar dados do CNPJ" },
      { status: 500 }
    );
  }
}

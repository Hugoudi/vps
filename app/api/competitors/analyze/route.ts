/**
 * GET /api/competitors/analyze?termo=notebook&uf=SP&limit=20
 *
 * Analisa fornecedores concorrentes reais no PNCP.
 * Busca licitações homologadas e identifica quem são os vencedores,
 * quanto cobraram, onde atuam e com que frequência ganham.
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { fetchPncpDelta } from "@/lib/pncp";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 55;

interface OrgaoDemandaStats {
  cnpj: string;
  razaoSocial: string;
  totalCompras: number;
  valorTotalEstimado: number;
  ufs: Set<string>;
  produtos: Set<string>;
  ultimaPublicacao: Date | null;
}

function normalizeText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export async function GET(req: NextRequest) {
  const startTime = Date.now();
  const [, err] = await requirePermission("canViewProposals");
  if (err) return err;

  const termo = (req.nextUrl.searchParams.get("termo") ?? "").trim();
  const uf = (req.nextUrl.searchParams.get("uf") ?? "").trim().toUpperCase();
  const hoje = new Date();
  const defaultInicio = new Date(hoje.getFullYear() - 1, 0, 1);
  const dataInicioParam = req.nextUrl.searchParams.get("dataInicio");
  const dataFimParam = req.nextUrl.searchParams.get("dataFim");
  const since = dataInicioParam ? new Date(dataInicioParam + "T00:00:00") : defaultInicio;
  const until = dataFimParam ? new Date(dataFimParam + "T23:59:59") : hoje;
  const normalizedTermo = normalizeText(termo);
  if (isNaN(since.getTime()) || isNaN(until.getTime()) || since >= until) {
    return NextResponse.json({ error: "Datas inválidas. Use dataInicio e dataFim no formato YYYY-MM-DD." }, { status: 400 });
  }

  try {
    const periodo = `${since.toLocaleDateString("pt-BR")} – ${until.toLocaleDateString("pt-BR")}`;
    logger.info({ termo, uf, dataInicio: since.toISOString(), dataFim: until.toISOString() }, "[competitors-demand] iniciando análise");

    const meses: Array<{ de: Date; ate: Date }> = [];
    const cur = new Date(since.getFullYear(), since.getMonth(), 1);
    while (cur <= until) {
      const de = new Date(cur);
      const ate = new Date(cur.getFullYear(), cur.getMonth() + 1, 0, 23, 59, 59);
      meses.push({ de, ate: ate > until ? until : ate });
      cur.setMonth(cur.getMonth() + 1);
    }

    const raw: any[] = [];
    // maxPages=20 (sem UF) ou 30 (com UF) com strideSample=true
    // Cobre ~1000-1500 publicações/mês com distribuição uniforme pelo dataset
    const maxPages = uf ? 50 : 30;
    const LOTE = 3;
    for (let i = 0; i < meses.length; i += LOTE) {
      if (Date.now() - startTime > 45_000) break;
      const lote = meses.slice(i, i + LOTE);
      const settled = await Promise.allSettled(
        lote.map(({ de, ate }) => fetchPncpDelta(de, ate, maxPages, undefined, uf || undefined, true))
      );
      for (const r of settled) {
        if (r.status === "fulfilled") raw.push(...r.value);
      }
    }

    // Remove duplicados e filtra por termo
    const seen = new Set<string>();
    let contratacoes = raw.filter((c) => {
      const id = `${c.orgaoEntidade?.cnpj}-${c.anoCompra}-${c.sequencialCompra}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });

    if (normalizedTermo.length >= 2) {
      contratacoes = contratacoes.filter((c) => {
        const obj = normalizeText(c.objetoCompra ?? c.objeto ?? "");
        const kw = normalizeText(c.palavrasChave ?? "");
        return obj.includes(normalizedTermo) || kw.includes(normalizedTermo);
      });
    }

    if (!contratacoes.length) {
      return NextResponse.json({
        termo: termo || "Todos",
        uf: uf || "Todas",
        periodo,
        totalLicitacoes: 0,
        totalOrgaos: 0,
        orgaos: [],
        atuacaoNacional: [],
        recomendacoes: [
          "Nenhuma licitação encontrada para os critérios informados.",
          "Tente termos mais amplos ou verifique se há dados para o período/UF.",
        ],
      });
    }

    const porCnpjOrgao = new Map<string, OrgaoDemandaStats>();

    for (const c of contratacoes) {
      const cnpjOrgao = c.orgaoEntidade?.cnpj;
      const razaoOrgao = c.orgaoEntidade?.razaoSocial ?? "Órgão não identificado";
      const ufOrgao = c.unidadeOrgao?.ufSigla ?? c.orgaoEntidade?.ufSigla ?? "BR";
      const valor = c.valorTotalEstimado ?? 0;
      const objeto = c.objetoCompra ?? "";

      if (!cnpjOrgao) continue;
      const key = cnpjOrgao;

      if (!porCnpjOrgao.has(key)) {
        porCnpjOrgao.set(key, {
          cnpj: cnpjOrgao,
          razaoSocial: razaoOrgao,
          totalCompras: 0,
          valorTotalEstimado: 0,
          ufs: new Set(),
          produtos: new Set(),
          ultimaPublicacao: null,
        });
      }

      const stats = porCnpjOrgao.get(key)!;
      stats.totalCompras++;
      stats.valorTotalEstimado += valor;
      stats.ufs.add(ufOrgao);
      if (stats.produtos.size < 5) stats.produtos.add(objeto.slice(0, 100));
      
      const dataPub = new Date(c.dataPublicacaoPncp);
      if (!stats.ultimaPublicacao || dataPub > stats.ultimaPublicacao) {
        stats.ultimaPublicacao = dataPub;
      }
    }

    const orgaos = Array.from(porCnpjOrgao.values())
      .map((stats) => ({
        cnpj: stats.cnpj,
        razaoSocial: stats.razaoSocial,
        totalCompras: stats.totalCompras,
        valorTotalEstimado: Math.round(stats.valorTotalEstimado * 100) / 100,
        valorMedioEstimado: stats.totalCompras > 0 ? Math.round((stats.valorTotalEstimado / stats.totalCompras) * 100) / 100 : 0,
        ufs: Array.from(stats.ufs),
        ufsCount: stats.ufs.size,
        produtos: Array.from(stats.produtos),
        ultimaPublicacao: stats.ultimaPublicacao?.toISOString().split("T")[0] ?? null,
        atividadeRecente: stats.ultimaPublicacao ? (hoje.getTime() - stats.ultimaPublicacao.getTime()) < 30 * 86_400_000 : false,
      }))
      .sort((a, b) => b.valorTotalEstimado - a.valorTotalEstimado);

    const atuacaoNacional = [...orgaos]
      .sort((a, b) => b.ufsCount - a.ufsCount)
      .slice(0, 5);

    const duration = Date.now() - startTime;
    logger.info({ 
      termo, 
      uf, 
      periodo,
      totalLicitacoes: contratacoes.length, 
      totalOrgaos: orgaos.length,
      durationMs: duration 
    }, "[competitors-demand] análise concluída");

    return NextResponse.json({
      termo: termo || "Todos",
      uf: uf || "Todas",
      periodo,
      totalLicitacoes: contratacoes.length,
      totalOrgaos: orgaos.length,
      tempoAnaliseMs: duration,
      orgaos,
      atuacaoNacional,
      recomendacoes: [
        orgaos[0]
          ? `${orgaos[0].razaoSocial} lidera a demanda com ${orgaos[0].totalCompras} publicações no período`
          : "Sem dados",
        atuacaoNacional[0]
          ? `${atuacaoNacional[0].razaoSocial} atua em ${atuacaoNacional[0].ufsCount} estado(s)`
          : "Sem dados",
        orgaos.length > 0
          ? `Valor médio estimado por órgão: R$ ${Math.round(orgaos.reduce((s, c) => s + c.valorMedioEstimado, 0) / orgaos.length).toLocaleString("pt-BR")}`
          : "Sem dados",
      ],
      observacao: "Esta análise mostra a demanda publicada pelos órgãos no período selecionado. Para fornecedores vencedores reais, use a aba 'Vencedores (Dados Reais)'.",
    });

  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Erro ao analisar demanda dos órgãos";
    const duration = Date.now() - startTime;
    logger.error({ err: message, durationMs: duration }, "[competitors-demand] erro");
    return NextResponse.json({ 
      error: message,
      durationMs: duration,
    }, { status: 502 });
  }
}

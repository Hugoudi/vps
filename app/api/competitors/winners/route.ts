/**
 * GET /api/competitors/winners?termo=notebook&uf=RO&dataInicio=2025-01-01&dataFim=2025-12-31
 *
 * Busca fornecedores vencedores de licitações no PNCP.
 * Usa a MESMA estratégia do /api/market-price/by-region (Search API + itens detalhados).
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { getPncpCache, setPncpCache, winnersCacheKey } from "@/lib/pncp-cache";
import {
  normalizeText,
  searchContratos,
  fetchItensHomologados,
  parseNumeroControle,
  extrairMarcaModelo,
  searchSynonyms,
  synonymMap,
  EXCLUSAO_POR_PRODUTO,
} from "@/lib/pncp-search";

export const runtime = "nodejs";
export const maxDuration = 300;

function formatCurrency(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

interface FornecedorAcc {
  cnpj: string;
  razaoSocial: string;
  totalVitorias: number;
  valorTotal: number;
  valores: number[];
  ufs: Set<string>;
  orgaos: Set<string>;
  itens: Set<string>;
  ultimaVitoria: Date | null;
  licitacoes: Array<{
    numeroControle: string;
    orgao: string;
    objeto: string;
    valor: number;
    data: string;
    uf: string;
    modalidade: string | null;
  }>;
}

function acumular(map: Map<string, FornecedorAcc>, item: {
  ctrl: string; itemNum: string; cnpjForn: string; nomeForn: string; valor: number;
  orgao: string; uf: string; objeto: string; dataStr: string; modalidade: string | null;
}, seen: Set<string>) {
  const key = `${item.ctrl}::${item.itemNum}::${item.cnpjForn}`;
  if (seen.has(key)) return;
  seen.add(key);
  if (!map.has(item.cnpjForn)) {
    map.set(item.cnpjForn, { cnpj: item.cnpjForn, razaoSocial: item.nomeForn, totalVitorias: 0, valorTotal: 0, valores: [], ufs: new Set(), orgaos: new Set(), itens: new Set(), ultimaVitoria: null, licitacoes: [] });
  }
  const f = map.get(item.cnpjForn)!;
  f.totalVitorias++;
  f.valores.push(item.valor);
  f.valorTotal += item.valor;
  if (item.uf) f.ufs.add(item.uf);
  if (item.orgao) f.orgaos.add(item.orgao);
  if (item.objeto) f.itens.add(item.objeto);
  const dt = item.dataStr ? new Date(item.dataStr) : null;
  if (dt && !isNaN(dt.getTime()) && (!f.ultimaVitoria || dt > f.ultimaVitoria)) f.ultimaVitoria = dt;
  if (f.licitacoes.length < 50) f.licitacoes.push({ numeroControle: item.ctrl, orgao: item.orgao, objeto: item.objeto, valor: item.valor, data: item.dataStr, uf: item.uf, modalidade: item.modalidade });
}

const BASE_CONTRATOS = "https://pncp.gov.br/api/consulta/v1";

function toYYYYMMDD(d: Date) {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}

async function fetchContratosPage(
  dataInicial: string, dataFinal: string, pagina: number, tam = 100,
): Promise<{ data: any[]; totalPaginas: number }> {
  try {
    const url = `${BASE_CONTRATOS}/contratos?dataInicial=${dataInicial}&dataFinal=${dataFinal}&pagina=${pagina}&tamanhoPagina=${tam}`;
    const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return { data: [], totalPaginas: 1 };
    const j = await res.json().catch(() => null);
    if (!j) return { data: [], totalPaginas: 1 };
    return { data: Array.isArray(j) ? j : (j?.data ?? []), totalPaginas: j?.totalPaginas ?? 1 };
  } catch { return { data: [], totalPaginas: 1 }; }
}

// ── handler ─────────────────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  const startTime = Date.now();
  const [, err] = await requirePermission("canViewProposals");
  if (err) return err;

  const termo = (req.nextUrl.searchParams.get("termo") ?? "").trim();
  const uf    = (req.nextUrl.searchParams.get("uf") ?? "").trim().toUpperCase();

  const hoje = new Date();
  const defaultInicio = new Date(hoje.getFullYear() - 1, 0, 1);
  const dataInicioParam = req.nextUrl.searchParams.get("dataInicio");
  const dataFimParam    = req.nextUrl.searchParams.get("dataFim");
  const since = dataInicioParam ? new Date(dataInicioParam + "T00:00:00") : defaultInicio;
  const until = dataFimParam   ? new Date(dataFimParam   + "T23:59:59") : hoje;

  if (isNaN(since.getTime()) || isNaN(until.getTime()) || since >= until)
    return NextResponse.json({ error: "Datas inválidas." }, { status: 400 });
  if (Math.ceil((until.getTime() - since.getTime()) / 86_400_000) > 365)
    return NextResponse.json({ error: "Período máximo: 365 dias." }, { status: 400 });
  if (termo.length < 2)
    return NextResponse.json({ error: "Informe um termo (mínimo 2 caracteres)" }, { status: 400 });

  const sinceStr = since.toISOString().slice(0, 10); // YYYY-MM-DD
  const untilStr = until.toISOString().slice(0, 10);
  const periodo  = `${since.toLocaleDateString("pt-BR")} – ${until.toLocaleDateString("pt-BR")}`;

  const cacheKey = winnersCacheKey(termo, uf, sinceStr, untilStr) + ":v7";
  const cached = await getPncpCache(cacheKey);
  if (cached) return NextResponse.json(cached);

  try {
    const normalizedProduto = normalizeText(termo);
    const fornMap = new Map<string, FornecedorAcc>();
    const seen    = new Set<string>();

    // ── 1. Busca via Search API (MESMA lógica do by-region) ─────────────────
    const termoBase = uf ? `${termo} ${uf}` : termo;
    const termosBusca = [termoBase];
    if (uf && termo !== termoBase.replace(` ${uf}`, "")) {
      termosBusca.push(termo);
    }
    for (const [key, syns] of Object.entries(searchSynonyms)) {
      if (normalizedProduto === key || normalizedProduto.includes(key)) {
        syns.filter(s => s !== normalizedProduto).forEach(s => {
          termosBusca.push(uf ? `${s} ${uf}` : s);
          if (uf) termosBusca.push(s);
        });
        break;
      }
    }
    const termosUnicos = [...new Set(termosBusca)];
    const isTermoGenerico = normalizedProduto.split(/\s+/).length === 1 && normalizedProduto.length >= 5 && normalizedProduto.length <= 12;
    const maxPagesTotal = isTermoGenerico ? 120 : 80;
    const pagesPerTermo = Math.max(2, Math.floor(maxPagesTotal / termosUnicos.length));
    const allPages = await Promise.all(
      termosUnicos.flatMap(t =>
        Array.from({ length: pagesPerTermo }, (_, i) => searchContratos(t, i + 1, 50))
      )
    );
    const totalEncontrados = allPages.reduce((sum, p) => sum + (p.total ?? 0), 0);
    const seenContracts = new Set<string>();
    let contratos: any[] = [];
    for (const p of allPages) {
      for (const c of p.items) {
        const ctrl = c.numero_controle_pncp ?? "";
        if (!ctrl || seenContracts.has(ctrl)) continue;
        seenContracts.add(ctrl);
        contratos.push(c);
      }
    }
    contratos = contratos.slice(0, 1000);

    // ── 1b. Complemento via /contratos (objeto do contrato contém o termo) ──
    // Busca distribuída (stride) para capturar mais contratos históricos
    const di = toYYYYMMDD(since);
    const df = toYYYYMMDD(until);
    const pg1 = await fetchContratosPage(di, df, 1, 100);
    if (pg1.data.length > 0) {
      const totalPaginas = Math.min(pg1.totalPaginas, 2000);
      const MAX_EXTRA = 120;
      const extraPages: number[] = [1];
      if (totalPaginas > 1) {
        const stride = Math.max(1, Math.floor((totalPaginas - 1) / (MAX_EXTRA - 1)));
        for (let p = 1 + stride; p <= totalPaginas && extraPages.length < MAX_EXTRA; p += stride) {
          extraPages.push(p);
        }
      }
      const BATCH = 8;
      const extraContracts: any[] = [...pg1.data];
      for (let i = 1; i < extraPages.length; i += BATCH) {
        if (Date.now() - startTime > 240_000) break;
        const batch = extraPages.slice(i, i + BATCH);
        const settled = await Promise.allSettled(batch.map((p) => fetchContratosPage(di, df, p, 100)));
        for (const r of settled) {
          if (r.status === "fulfilled") extraContracts.push(...r.value.data);
        }
      }
      const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const termoNorm = norm(termo);
      const complementares = extraContracts.filter((c) => {
        const ctrl = (c.numeroControlePNCP ?? c.numero_controle_pncp ?? "").trim();
        if (!ctrl || seenContracts.has(ctrl)) return false;
        const cUf = (c.unidadeOrgao?.ufSigla ?? c.uf ?? "").toUpperCase();
        if (uf && cUf !== uf) return false;
        const d = (c.dataAssinatura ?? c.data_assinatura ?? "").slice(0, 10);
        if (d && (d < sinceStr || d > untilStr)) return false;
        const obj = norm(c.objetoContrato ?? c.objeto_contrato ?? c.description ?? "");
        return obj.includes(termoNorm);
      });
      // Limita complementares e normaliza formato para o mesmo shape da Search API
      for (const c of complementares.slice(0, 600)) {
        const ctrl = (c.numeroControlePNCP ?? c.numero_controle_pncp ?? "").trim();
        seenContracts.add(ctrl);
        contratos.push({
          numero_controle_pncp: ctrl,
          uf_sigla: (c.unidadeOrgao?.ufSigla ?? c.uf ?? "").toUpperCase(),
          data_publicacao_pncp: (c.dataAssinatura ?? c.data_assinatura ?? "").slice(0, 10),
          orgao_nome: c.nomeOrgao ?? c.orgaoEntidade?.razaoSocial ?? "",
          modalidade: c.modalidade ?? c.modalidadeContratacao?.descricao ?? null,
        });
      }
    }
    contratos = contratos.slice(0, 1400);

    // Palavras significativas + sinônimos + exclusões (MESMO do by-region)
    const prodWordsList = normalizedProduto.split(/\s+/).filter((w: string) => w.length > 3);
    const synonymTerms = synonymMap[normalizedProduto] ?? [];
    const exclusoes: string[] = Object.entries(EXCLUSAO_POR_PRODUTO)
      .filter(([key]) => normalizedProduto === key || normalizedProduto.startsWith(key + " "))
      .flatMap(([, excs]) => excs);

    const itemMatches = (desc: string): boolean => {
      if (exclusoes.some((exc: string) => desc.includes(exc))) return false;
      if (synonymTerms.some((t: string) => {
        const regex = new RegExp(`\\b${t.replace(/\s+/g, '\\s+')}\\b`);
        return regex.test(desc);
      })) return true;
      if (prodWordsList.length > 0 && prodWordsList.every((w: string) => desc.includes(w))) return true;
      return desc.includes(normalizedProduto);
    };

    // ── 2. Processa itens com concorrência limitada ────────────────────────
    const contratosAnalisados = new Set<string>();
    const CONCURRENCY = 15;
    async function processBatch(batch: any[]) {
      await Promise.allSettled(
        batch.map(async (c: any) => {
          const parsed = parseNumeroControle(c.numero_controle_pncp ?? "");
          if (!parsed) return;
          const cUf = (c.uf_sigla ?? c.uf ?? "XX").toUpperCase();
          if (uf && cUf !== uf) return;
          const d = (c.data_publicacao_pncp ?? c.data_inicio_vigencia ?? "").slice(0, 10);
          if (d && (d < sinceStr || d > untilStr)) return;

          const itens = await fetchItensHomologados(parsed.cnpj, parsed.ano, parsed.seq, itemMatches);
          if (itens.length > 0) contratosAnalisados.add(c.numero_controle_pncp ?? "");
          for (const item of itens) {
            const homologado: number | null = item.valorUnitarioHomologado > 0 ? item.valorUnitarioHomologado : null;
            if (!homologado) continue;
            const vencedor = (item as any).__vencedor ?? null;
            const cnpjForn = (vencedor?.niFornecedor ?? "").replace(/\D/g, "");
            if (!cnpjForn || cnpjForn.length < 11) continue;
            const nomeForn = vencedor?.nomeRazaoSocialFornecedor ?? cnpjForn;
            const orgao = (c.orgao_nome ?? "").slice(0, 80);
            const dataStr = c.data_publicacao_pncp
              ? c.data_publicacao_pncp.slice(0, 10)
              : (c.data_inicio_vigencia ? c.data_inicio_vigencia.slice(0, 10) : "");

            acumular(fornMap, {
              ctrl: c.numero_controle_pncp ?? "",
              itemNum: String(item.numeroItem ?? "0"),
              cnpjForn,
              nomeForn,
              valor: homologado,
              orgao,
              uf: cUf,
              objeto: (item.descricao ?? item.materialServico ?? "").slice(0, 300),
              dataStr,
              modalidade: c.modalidade ?? null,
            }, seen);
          }
        })
      );
    }

    for (let i = 0; i < contratos.length; i += CONCURRENCY) {
      if (Date.now() - startTime > 290_000) break;
      await processBatch(contratos.slice(i, i + CONCURRENCY));
    }

    logger.info({
      termo, uf, periodo: `${sinceStr}..${untilStr}`,
      searchTotal: totalEncontrados,
      contratosProcessados: contratos.length,
      contratosComItens: contratosAnalisados.size,
      itensVencedores: seen.size,
      fornecedores: fornMap.size,
    }, "[winners] processamento detalhado");

    const elapsed = Date.now() - startTime;
    logger.info({ termo, uf, contratos: contratos.length, itens: seen.size, fornecedores: fornMap.size, elapsed }, "[winners] concluído");

    // ── 3. Monta resultado ─────────────────────────────────────────────────
    const resultado = Array.from(fornMap.values())
      .map((f) => ({
        cnpj: f.cnpj,
        razaoSocial: f.razaoSocial,
        totalVitorias: f.totalVitorias,
        valorTotal:    Math.round(f.valorTotal * 100) / 100,
        valorMedio:    f.totalVitorias > 0 ? Math.round((f.valorTotal / f.totalVitorias) * 100) / 100 : 0,
        menorValor:    f.valores.length ? Math.min(...f.valores) : 0,
        maiorValor:    f.valores.length ? Math.max(...f.valores) : 0,
        ufs:           Array.from(f.ufs).sort(),
        ufsCount:      f.ufs.size,
        orgaos:        Array.from(f.orgaos),
        orgaosCount:   f.orgaos.size,
        produtos:      Array.from(f.itens),
        ultimaVitoria: f.ultimaVitoria?.toISOString().slice(0, 10) ?? null,
        atividadeRecente: f.ultimaVitoria ? (Date.now() - f.ultimaVitoria.getTime()) < 90 * 86_400_000 : false,
        licitacoes:    f.licitacoes.sort((a, b) => (b.data > a.data ? 1 : -1)),
      }))
      .sort((a, b) => b.valorTotal - a.valorTotal);

    const payload = {
      termo, uf: uf || "Todas", periodo,
      totalFornecedores:        resultado.length,
      totalContratosEncontrados: contratos.length,
      totalContratosAnalisados:  contratosAnalisados.size,
      contratosComFornecedor:    resultado.reduce((s, f) => s + f.totalVitorias, 0),
      totalContratosCobertura:   contratosAnalisados.size,
      coberturaPct:              100,
      cacheHits:                 0,
      cacheMiss:                 0,
      novosNoCache:              0,
      tempoAnaliseMs:            elapsed,
      fonte:                     "PNCP Search API + itens homologados (mesma estratégia do Heatmap)",
      observacao:                resultado.length === 0
        ? `Nenhum fornecedor encontrado para "${termo}"${uf ? ` em ${uf}` : ""} no período.`
        : `${resultado.length} fornecedores · ${contratosAnalisados.size} contratos com itens · ${resultado.reduce((s, f) => s + f.totalVitorias, 0)} vitórias`,
      fornecedores: resultado,
      insights: [
        resultado[0] ? `${resultado[0].razaoSocial} lidera com ${formatCurrency(resultado[0].valorTotal)}` : null,
        resultado.length > 1 ? `Top 3 concentram ${formatCurrency(resultado.slice(0, 3).reduce((s, f) => s + f.valorTotal, 0))}` : null,
        `${contratosAnalisados.size} contratos com "${termo}"${uf ? ` em ${uf}` : ""} no período`,
      ].filter(Boolean),
    };
    await setPncpCache(cacheKey, payload);
    return NextResponse.json(payload);

  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erro desconhecido";
    logger.error({ err: msg }, "[winners] erro");
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}





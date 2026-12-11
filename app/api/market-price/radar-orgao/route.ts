/**
 * GET /api/market-price/radar-orgao
 *
 * Detecta órgãos que repetem licitações.
 * Fonte primária: banco de dados (RadarOrgao) — busca rápida, funciona offline.
 * Fallback: API pública do PNCP — popula/atualiza o banco quando dados estão
 * ausentes ou desatualizados (>24h).
 *
 * Retorna todos os órgãos detectados, ordenados por ocorrências.
 */

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { buildPncpUrl, fetchPncpDelta, fetchPncpOpenProposals, type PncpContratacao } from "@/lib/pncp";
import { getPncpCache, setPncpCache, radarOrgaoCacheKey, CACHE_TTL_30M } from "@/lib/pncp-cache";

export const runtime = "nodejs";
export const maxDuration = 55;

const STALE_HOURS = 24;

const KEYWORD_RULES: Array<{ label: string; terms: string[] }> = [
  // "servidor" e "rede" removidos — ambiguos (servidor público, rede de esgotos)
  { label: "TI", terms: ["computador", "notebook", "impressora", "software", "switch", "licenca", "hardware", "datacenter", "data center", "servidor de dados", "servidor web"] },
  { label: "Saúde", terms: ["hospital", "medic", "ambulator", "insumo hospitalar", "laborator", "odontolog", "enferm"] },
  { label: "Mobiliário", terms: ["cadeira", "mesa", "armario", "estante", "mobiliario", "gaveteiro"] },
  { label: "Limpeza", terms: ["limpeza", "detergente", "sabao", "desinfetante", "higiene"] },
  { label: "Alimentos", terms: ["alimento", "merenda", "genero alimenticio", "arroz", "feijao", "carne", "leite"] },
  { label: "Construção", terms: ["cimento", "tijolo", "obra", "construcao", "manutencao predial"] },
  { label: "Veículos", terms: ["veiculo", "automovel", "onibus", "caminhao", "combustivel"] },
  { label: "Serviços", terms: ["consultoria", "terceirizacao", "locacao de", "suporte tecnico"] },
];

function normalizeText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function matchKeywordTerm(txt: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(txt);
}

function inferKeyword(c: PncpContratacao): string {
  const keywordsFromPncp = (c.palavrasChave ?? "").split(/[;,|]/).map((k) => k.trim()).filter(Boolean);
  if (keywordsFromPncp.length > 0) return keywordsFromPncp[0].slice(0, 40);

  const normalizedObj = normalizeText(c.objetoCompra ?? "");
  for (const rule of KEYWORD_RULES) {
    if (rule.terms.some((term) => matchKeywordTerm(normalizedObj, term))) {
      return rule.label;
    }
  }

  return "Geral";
}

function parseIsoDate(value?: string): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function extractUf(c: PncpContratacao): string | null {
  return c.orgaoEntidade?.ufSigla ?? c.unidadeOrgao?.ufSigla ?? null;
}

// ── Busca do PNCP e persiste no banco ─────────────────────────────────────

async function refreshRadarFromPncp(): Promise<void> {
  const now = new Date();
  const since = new Date(now.getTime() - 120 * 86_400_000);

  const [openRes, deltaRes] = await Promise.allSettled([
    fetchPncpOpenProposals(10),
    fetchPncpDelta(since, now, 6),
  ]);

  const contratacoesRaw: PncpContratacao[] = [
    ...(openRes.status === "fulfilled" ? openRes.value : []),
    ...(deltaRes.status === "fulfilled" ? deltaRes.value : []),
  ];

  if (!contratacoesRaw.length) return;

  // Deduplica por CNPJ + ano + sequencial
  const unique = new Map<string, PncpContratacao>();
  for (const c of contratacoesRaw) {
    const cnpj = c.orgaoEntidade?.cnpj;
    const ano = c.anoCompra;
    const seq = c.sequencialCompra;
    if (!cnpj || !ano || !seq) continue;
    const id = `${cnpj}-${ano}-${seq}`;
    if (!unique.has(id)) unique.set(id, c);
  }

  const contratacoes = Array.from(unique.values());

  // Agrupa por órgão + keyword
  const grouped = new Map<
    string,
    {
      orgaoNome: string;
      keyword: string;
      cnpjOrgao: string;
      uf: string | null;
      datas: Date[];
      valorTotal: number;
      lastUrl: string;
    }
  >();

  for (const c of contratacoes) {
    const dataPublicacao = parseIsoDate(c.dataPublicacaoPncp);
    if (!dataPublicacao) continue;

    const orgaoNome = (c.orgaoEntidade?.razaoSocial ?? "Órgão não informado").trim();
    const keyword = inferKeyword(c);
    const key = `${orgaoNome.toLowerCase()}||${keyword.toLowerCase()}`;
    const lastUrl = buildPncpUrl(c.orgaoEntidade.cnpj, c.anoCompra, c.sequencialCompra);
    const uf = extractUf(c);

    const existing = grouped.get(key);
    if (existing) {
      existing.datas.push(dataPublicacao);
      existing.valorTotal += c.valorTotalEstimado ?? 0;
      existing.lastUrl = lastUrl;
    } else {
      grouped.set(key, {
        orgaoNome,
        keyword,
        cnpjOrgao: c.orgaoEntidade.cnpj,
        uf,
        datas: [dataPublicacao],
        valorTotal: c.valorTotalEstimado ?? 0,
        lastUrl,
      });
    }
  }

  // Calcula métricas e persiste com upsert
  for (const g of grouped.values()) {
    if (g.datas.length < 2) continue;

    const sorted = [...g.datas].sort((a, b) => a.getTime() - b.getTime());
    let totalDias = 0;
    for (let i = 1; i < sorted.length; i++) {
      totalDias += Math.round((sorted[i].getTime() - sorted[i - 1].getTime()) / 86_400_000);
    }
    const intervaloDias = Math.max(1, Math.round(totalDias / (sorted.length - 1)));
    const lastDataPub = sorted[sorted.length - 1];
    const proximaEstimada = new Date(lastDataPub.getTime() + intervaloDias * 86_400_000);

    await prisma.radarOrgao.upsert({
      where: { orgaoNome_keyword: { orgaoNome: g.orgaoNome, keyword: g.keyword } },
      create: {
        orgaoNome: g.orgaoNome,
        keyword: g.keyword,
        cnpjOrgao: g.cnpjOrgao,
        uf: g.uf,
        ocorrencias: sorted.length,
        intervaloDias,
        proximaEstimada,
        valorTotalAccumulado: g.valorTotal,
        lastUrl: g.lastUrl,
        lastDataPub,
        fonteDados: "PNCP",
      },
      update: {
        cnpjOrgao: g.cnpjOrgao,
        uf: g.uf,
        ocorrencias: sorted.length,
        intervaloDias,
        proximaEstimada,
        valorTotalAccumulado: g.valorTotal,
        lastUrl: g.lastUrl,
        lastDataPub,
        fonteDados: "PNCP",
        updatedAt: new Date(),
      },
    });
  }
}

// ── Handler ───────────────────────────────────────────────────────────────

export async function GET(request: Request) {
  const [, err] = await requirePermission("canViewProposals");
  if (err) return err;

  const { searchParams } = new URL(request.url);
  const ufFilter = searchParams.get("uf");

  // 1. Tenta cache Redis (mais rápido) — chave inclui filtro
  const cacheKey = `${radarOrgaoCacheKey()}:${ufFilter ?? "all"}`;
  const cached = await getPncpCache(cacheKey);
  if (cached) return NextResponse.json(cached);

  // 2. Busca do banco — ordenado por ocorrências decrescente
  const where = ufFilter && ufFilter !== "todos"
    ? { uf: ufFilter }
    : {};

  let dbRows = await prisma.radarOrgao.findMany({
    where,
    orderBy: [{ ocorrencias: "desc" }, { valorTotalAccumulado: "desc" }],
  });

  // 3. Se banco vazio ou stale (>24h sem update), refresca do PNCP
  const staleThreshold = new Date(Date.now() - STALE_HOURS * 60 * 60 * 1000);
  const needsRefresh = dbRows.length === 0 || dbRows.every((r) => r.updatedAt < staleThreshold);

  if (needsRefresh) {
    try {
      await refreshRadarFromPncp();
      // Releitura após refresh
      dbRows = await prisma.radarOrgao.findMany({
        orderBy: [{ ocorrencias: "desc" }, { valorTotalAccumulado: "desc" }],
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erro ao buscar PNCP";
      // Se tem dados antigos no banco, retorna eles com aviso
      if (dbRows.length > 0) {
        const radar = dbRows.map((r) => ({
          orgaoNome: r.orgaoNome,
          keyword: r.keyword,
          uf: r.uf,
          ocorrencias: r.ocorrencias,
          intervaloDias: r.intervaloDias,
          proximaEstimada: r.proximaEstimada,
          valorTotalAccumulado: r.valorTotalAccumulado,
          lastUrl: r.lastUrl,
          lastDataPub: r.lastDataPub,
          fonteDados: r.fonteDados,
          atualizadoEm: r.updatedAt,
          stale: true,
          staleReason: msg,
        }));
        await setPncpCache(cacheKey, { radar }, CACHE_TTL_30M);
        return NextResponse.json({ radar, stale: true, staleReason: msg });
      }
      // Sem dados no banco e PNCP falhou
      return NextResponse.json({ error: msg, radar: [] }, { status: 502 });
    }
  }

  const radar = dbRows.map((r) => ({
    orgaoNome: r.orgaoNome,
    keyword: r.keyword,
    uf: r.uf,
    ocorrencias: r.ocorrencias,
    intervaloDias: r.intervaloDias,
    proximaEstimada: r.proximaEstimada,
    valorTotalAccumulado: r.valorTotalAccumulado,
    lastUrl: r.lastUrl,
    lastDataPub: r.lastDataPub,
    fonteDados: r.fonteDados,
    atualizadoEm: r.updatedAt,
  }));

  await setPncpCache(cacheKey, { radar }, CACHE_TTL_30M);
  return NextResponse.json({ radar });
}

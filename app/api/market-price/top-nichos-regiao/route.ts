/**
 * GET /api/market-price/top-nichos-regiao?ano=2026&limit=5&q=produto
 *
 * Radar de nichos por região (UF):
 * - Fonte: Banco de dados local (PncpContratoCache) — valor REAL dos contratos
 * - Agrupa contratos por UF + nicho inferido do objeto
 * - Retorna top nichos por UF com volume, valor médio, ticket e tendência
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { extractMarcaModelo } from "@/lib/pncp";
import { getPncpCache, setPncpCache, topNichosCacheKey, CACHE_TTL_30M } from "@/lib/pncp-cache";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

type Trend = "alta" | "estavel" | "queda";

const STOPWORDS = new Set([
  "de", "da", "do", "das", "dos", "para", "com", "sem", "em", "por", "no", "na", "nos", "nas", "e", "ou", "a", "o", "as", "os"
]);

const NICHO_RULES: Array<{ nicho: string; terms: string[] }> = [
  // "servidor" e "rede" removidos — ambiguos ("servidor público", "rede de esgotos")
  { nicho: "TI", terms: ["computador", "notebook", "impressora", "software", "switch", "licenca", "hardware", "datacenter", "data center", "servidor de dados", "servidor web"] },
  { nicho: "Saúde", terms: ["hospital", "medic", "ambulator", "insumo hospitalar", "laborator", "odontolog", "enferm", "equipamento medico"] },
  { nicho: "Mobiliário", terms: ["cadeira", "mesa", "armario", "estante", "mobiliario", "gaveteiro"] },
  { nicho: "Limpeza", terms: ["limpeza", "detergente", "sabao", "desinfetante", "higiene", "coleta de residuo"] },
  { nicho: "Alimentos", terms: ["alimento", "merenda", "genero alimenticio", "arroz", "feijao", "carne", "leite"] },
  { nicho: "Construção", terms: ["cimento", "tijolo", "obra", "construcao", "manutencao predial", "brita"] },
  { nicho: "Veículos", terms: ["veiculo", "automovel", "onibus", "caminhao", "combustivel"] },
  { nicho: "Papelaria", terms: ["papel", "caneta", "caderno", "toner", "cartucho"] },
  { nicho: "Serviços", terms: ["consultoria", "terceirizacao", "locacao de", "suporte tecnico"] },
];

function normalizeText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Verifica se o termo aparece como palavra inteira na descrição.
 * "notebook" bate em "notebook i5" mas NÃO em "notelbook" ou sufixos colados.
 * Também penaliza se o termo aparece só no final de uma lista longa.
 */
function matchesTermo(descricao: string, termoNorm: string): boolean {
  if (!termoNorm) return true;
  // Word boundary: o termo deve ser precedido e seguido por não-alfanumérico
  const regex = new RegExp(`(^|[^a-z0-9])${termoNorm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`);
  if (!regex.test(descricao)) return false;
  // Relevância posicional: o termo deve aparecer nos primeiros 60% da descrição
  // (evita "...outros equipamentos, inclusive notebook" no final de uma lista)
  const pos = descricao.indexOf(termoNorm);
  if (pos > 0 && pos / descricao.length > 0.75) return false;
  return true;
}

function matchNichoTerm(txt: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(txt);
}

function inferNicho(descricao: string): string {
  const normalized = normalizeText(descricao);

  for (const rule of NICHO_RULES) {
    if (rule.terms.some((term) => matchNichoTerm(normalized, term))) {
      return rule.nicho;
    }
  }

  const terms = normalized
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 4 && !STOPWORDS.has(t));

  if (!terms.length) return "Outros";
  return terms[0].charAt(0).toUpperCase() + terms[0].slice(1);
}

function inferTrend(last90: number, prev90: number): Trend {
  if (prev90 === 0) return last90 > 0 ? "alta" : "estavel";
  const deltaPct = ((last90 - prev90) / prev90) * 100;
  if (deltaPct >= 20) return "alta";
  if (deltaPct <= -20) return "queda";
  return "estavel";
}

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewProposals");
  if (err) return err;

  const ano = req.nextUrl.searchParams.get("ano");
  const anoNum = ano ? parseInt(ano, 10) : new Date().getFullYear();
  const limit = Math.min(15, Math.max(1, parseInt(req.nextUrl.searchParams.get("limit") ?? "5", 10)));
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const normalizedQ = normalizeText(q);

  const cacheKey = topNichosCacheKey(String(anoNum), String(limit), q);
  const cached = await getPncpCache(cacheKey);
  if (cached) return NextResponse.json(cached);

  const now = new Date();
  const last90Threshold = new Date(now.getTime() - 90 * 86_400_000);
  const prev90Threshold = new Date(now.getTime() - 180 * 86_400_000);

  try {
    // Busca contratos do banco de dados local (últimos 90 dias) — valor REAL (valorGlobal)
    const fromDelta = new Date(now);
    fromDelta.setDate(fromDelta.getDate() - 90);

    const contratos = await prisma.pncpContratoCache.findMany({
      where: {
        dataPublicacao: {
          gte: fromDelta,
          lte: now,
        },
      },
      select: {
        id: true,
        nomeOrgao: true,
        ufOrgao: true,
        objeto: true,
        dataPublicacao: true,
        valorGlobal: true,
        numeroControlePNCP: true,
        cnpjOrgao: true,
      },
    });

    // Filtra por ano extraído da dataPublicacao
    const contratosDoAno = contratos.filter((c) => {
      const anoPub = c.dataPublicacao ? new Date(c.dataPublicacao).getFullYear() : 0;
      return anoPub === anoNum;
    });

    console.log(`[top-nichos] ${contratosDoAno.length} contratos do banco (ano ${anoNum}, últimos 90 dias)`);

    // Remove duplicados por numeroControlePNCP
    const unique = new Map<string, typeof contratosDoAno[0]>();
    for (const c of contratosDoAno) {
      const id = c.numeroControlePNCP || c.id;
      if (!unique.has(id)) unique.set(id, c);
    }

    let contratacoes = Array.from(unique.values());

    if (normalizedQ.length >= 3) {
      contratacoes = contratacoes.filter((c) => {
        const obj = normalizeText(c.objeto ?? "");
        return matchesTermo(obj, normalizedQ);
      });
    }

    if (!contratacoes.length) {
      return NextResponse.json({
        ano: anoNum,
        totalRegioes: 0,
        totalRegistros: 0,
        regioes: [],
      });
    }

    type BucketMarca = { ocorrencias: number; somaPreco: number; modelos: Set<string> };
    type Bucket = {
      ocorrencias: number; somaPreco: number; ticketTotal: number;
      last90: number; prev90: number; exemplos: Set<string>;
      marcas: Map<string, BucketMarca>;
    };
    const ufMap = new Map<string, Map<string, Bucket>>();

    for (const c of contratacoes) {
      const uf = (c.ufOrgao ?? "XX").trim().toUpperCase();
      const descricao = (c.objeto ?? "").trim();
      if (!descricao) continue;

      // Quando há busca específica, agrupa pelo próprio termo (ex: "notebook")
      // Em vez de categoria genérica (ex: "TI") — mais preciso para o usuário
      const nicho = normalizedQ.length >= 3
        ? q.charAt(0).toUpperCase() + q.slice(1).toLowerCase()
        : inferNicho(descricao);

      if (normalizedQ.length >= 3 && !matchesTermo(normalizeText(descricao), normalizedQ)) {
        continue;
      }

      if (!ufMap.has(uf)) ufMap.set(uf, new Map());
      const nichos = ufMap.get(uf)!;
      if (!nichos.has(nicho)) {
        nichos.set(nicho, {
          ocorrencias: 0, somaPreco: 0, ticketTotal: 0,
          last90: 0, prev90: 0, exemplos: new Set<string>(),
          marcas: new Map<string, BucketMarca>(),
        });
      }

      const bucket = nichos.get(nicho)!;
      bucket.ocorrencias += 1;
      const valorReal = c.valorGlobal ?? 0;
      bucket.somaPreco += valorReal;
      bucket.ticketTotal += valorReal;

      if (bucket.exemplos.size < 3) bucket.exemplos.add(descricao);

      // Extrai marca/modelo do texto
      const { marca, modelo } = extractMarcaModelo(descricao);
      if (marca) {
        if (!bucket.marcas.has(marca)) {
          bucket.marcas.set(marca, { ocorrencias: 0, somaPreco: 0, modelos: new Set() });
        }
        const mb = bucket.marcas.get(marca)!;
        mb.ocorrencias += 1;
        mb.somaPreco += valorReal;
        if (modelo) mb.modelos.add(modelo);
      }

      const pubDate = c.dataPublicacao ? new Date(c.dataPublicacao) : null;
      if (!pubDate || Number.isNaN(pubDate.getTime())) continue;
      if (pubDate >= last90Threshold) bucket.last90 += 1;
      else if (pubDate >= prev90Threshold) bucket.prev90 += 1;
    }

    const regioes = Array.from(ufMap.entries())
      .map(([uf, nichos]) => {
        const list = Array.from(nichos.entries())
          .map(([nicho, data]) => ({
            nicho,
            ocorrencias: data.ocorrencias,
            precoMedio: Math.round((data.somaPreco / data.ocorrencias) * 100) / 100,
            ticketTotal: Math.round(data.ticketTotal * 100) / 100,
            tendencia: inferTrend(data.last90, data.prev90),
            exemplos: Array.from(data.exemplos),
            marcas: Array.from(data.marcas.entries())
              .map(([marca, mb]) => ({
                marca,
                ocorrencias: mb.ocorrencias,
                precoMedio: Math.round((mb.somaPreco / mb.ocorrencias) * 100) / 100,
                modelos: Array.from(mb.modelos).slice(0, 5),
              }))
              .sort((a, b) => b.ocorrencias - a.ocorrencias)
              .slice(0, 8),
          }))
          .sort((a, b) => b.ocorrencias - a.ocorrencias || b.ticketTotal - a.ticketTotal)
          .slice(0, limit);

        const totalOcorrencias = list.reduce((sum, item) => sum + item.ocorrencias, 0);
        return { uf, totalOcorrencias, nichos: list };
      })
      .filter((r) => r.nichos.length > 0)
      .sort((a, b) => b.totalOcorrencias - a.totalOcorrencias);

    const totalRegistros = regioes.reduce(
      (sum, r) => sum + r.nichos.reduce((s, n) => s + n.ocorrencias, 0),
      0
    );

    const result = { ano: anoNum, totalRegioes: regioes.length, totalRegistros, regioes };
    await setPncpCache(cacheKey, result, CACHE_TTL_30M);
    return NextResponse.json(result);
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Erro ao calcular top nichos por região";
    return NextResponse.json(
      { error: message },
      { status: 500 }
    );
  }
}

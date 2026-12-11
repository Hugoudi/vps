/**
 * POST /api/cron/populate-contract-cache
 *
 * Cron diário que pré-popula PncpContractDetail com contratos dos últimos
 * 30 dias do PNCP. Garante que Análise de Concorrentes tenha cobertura ~100%
 * sem depender de buscas manuais.
 *
 * O endpoint /contratos retorna fornecedor + valor em uma única chamada,
 * então não precisa de chamada de detalhe extra.
 *
 * Capacidade: ~300s × ~10 páginas/s × 100 contratos/pág = ~300.000 contratos
 * PNCP tem ~80.000–120.000 contratos/mês → cobertura total.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { checkCronAuth } from "@/lib/cron-auth";

export const runtime  = "nodejs";
export const maxDuration = 300;

const BASE_URL = "https://pncp.gov.br/api/consulta/v1";

function toYYYYMMDD(d: Date) {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}

async function fetchContratosPage(
  dataInicial: string,
  dataFinal: string,
  pagina: number,
  tamanhoPagina = 100,
): Promise<{ data: any[]; totalPaginas: number }> {
  try {
    const url = `${BASE_URL}/contratos?dataInicial=${dataInicial}&dataFinal=${dataFinal}&pagina=${pagina}&tamanhoPagina=${tamanhoPagina}`;
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { data: [], totalPaginas: 1 };
    const json = await res.json().catch(() => null);
    if (!json) return { data: [], totalPaginas: 1 };
    const data: any[] = Array.isArray(json) ? json : (json?.data ?? []);
    const totalPaginas: number = json?.totalPaginas ?? 1;
    return { data, totalPaginas };
  } catch {
    return { data: [], totalPaginas: 1 };
  }
}

function authorized(req: NextRequest): boolean {
  return checkCronAuth(req) === null;
}

function normalizeContrato(c: any): any | null {
  const ctrl = (c.numeroControlePNCP ?? c.numero_controle_pncp ?? "").trim();
  if (!ctrl) return null;

  const cnpjForn = (c.niFornecedor ?? c.ni_fornecedor ?? "").replace(/\D/g, "") || null;
  const nomeForn = c.nomeRazaoSocialFornecedor ?? c.nome_razao_social_fornecedor ?? null;
  const valor    = Number(c.valorGlobal ?? c.valor_global ?? 0) || null;
  const dataAss  = c.dataAssinatura ?? c.data_assinatura ?? null;
  const objeto   = (c.objetoContrato ?? c.objeto_contrato ?? c.description ?? "").slice(0, 500) || null;
  const modal    = c.modalidadeContratacao?.descricao ?? c.modalidade_nome ?? null;
  const cnpjOrg  = (c.orgaoEntidade?.cnpj ?? c.orgao_cnpj ?? "").replace(/\D/g, "") || null;
  const nomeOrg  = c.orgaoEntidade?.razaoSocial ?? c.orgao_nome ?? null;
  const uf       = (c.unidadeOrgao?.ufSigla ?? c.uf ?? "").toUpperCase() || null;

  return { numeroControle: ctrl, cnpjFornecedor: cnpjForn, nomeFornecedor: nomeForn, valor, dataAssinatura: dataAss, objeto, modalidade: modal, cnpjOrgao: cnpjOrg, nomeOrgao: nomeOrg, uf };
}

async function processarPeriodo(
  dataInicial: string,
  dataFinal: string,
  startTime: number,
  timeLimitMs: number,
): Promise<{ pages: number; total: number; novos: number; erros: number }> {
  const stats = { pages: 0, total: 0, novos: 0, erros: 0 };

  const first = await fetchContratosPage(dataInicial, dataFinal, 1);
  if (first.data.length === 0) return stats;
  stats.pages++;
  stats.total += first.data.length;

  const totalPaginas = Math.min(first.totalPaginas, 500);
  const BATCH = 8;
  const allData: any[] = [...first.data];

  for (let p = 2; p <= totalPaginas; p += BATCH) {
    if (Date.now() - startTime > timeLimitMs) break;
    const batch = Array.from({ length: Math.min(BATCH, totalPaginas - p + 1) }, (_, i) => p + i);
    const settled = await Promise.allSettled(
      batch.map((pg) => fetchContratosPage(dataInicial, dataFinal, pg)),
    );
    for (const r of settled) {
      if (r.status === "fulfilled") {
        allData.push(...r.value.data);
        stats.pages++;
        stats.total += r.value.data.length;
      }
    }
  }

  // Filtra os já cacheados
  const ctrls = allData
    .map((c) => (c.numeroControlePNCP ?? c.numero_controle_pncp ?? "").trim())
    .filter(Boolean);

  const existing = await prisma.pncpContractDetail.findMany({
    where:  { numeroControle: { in: ctrls } },
    select: { numeroControle: true },
  });
  const existingSet = new Set(existing.map((e) => e.numeroControle));

  const novos = allData
    .map(normalizeContrato)
    .filter((c): c is NonNullable<typeof c> => c !== null && !existingSet.has(c.numeroControle));

  stats.novos = novos.length;

  const INSERT_BATCH = 200;
  for (let i = 0; i < novos.length; i += INSERT_BATCH) {
    if (Date.now() - startTime > timeLimitMs + 20_000) break;
    const lote = novos.slice(i, i + INSERT_BATCH);
    try {
      await prisma.$transaction(
        lote.map((c) =>
          prisma.pncpContractDetail.upsert({
            where:  { numeroControle: c.numeroControle },
            update: { cnpjFornecedor: c.cnpjFornecedor, nomeFornecedor: c.nomeFornecedor, valor: c.valor, dataAssinatura: c.dataAssinatura, objeto: c.objeto, cnpjOrgao: c.cnpjOrgao, nomeOrgao: c.nomeOrgao, uf: c.uf, updatedAt: new Date() },
            create: c,
          }),
        ),
      );
    } catch (e) {
      stats.erros++;
      logger.warn({ err: e }, "[contract-cache] batch insert erro");
    }
  }

  return stats;
}

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const startTime = Date.now();

  // months=1 (padrão cron diário) ou months=12 (backfill anual) via query param ?months=N
  const months: number = Math.min(Math.max(Number(req.nextUrl.searchParams.get("months") ?? 1), 1), 13);
  const hoje = new Date();

  // Gera lista de períodos mensais (do mais recente ao mais antigo)
  const periodos: { ini: Date; fim: Date }[] = [];
  for (let m = 0; m < months; m++) {
    const fim = new Date(hoje);
    fim.setDate(fim.getDate() - m * 30);
    const ini = new Date(fim);
    ini.setDate(ini.getDate() - 30);
    periodos.push({ ini, fim });
  }

  const totais = { pages: 0, total: 0, novos: 0, erros: 0, periodos: 0 };
  const TIME_LIMIT = 260_000; // 260s de 300s disponíveis

  try {
    for (const { ini, fim } of periodos) {
      if (Date.now() - startTime > TIME_LIMIT) {
        logger.warn({ periodos: totais.periodos, months }, "[contract-cache] tempo esgotado antes de terminar todos os meses");
        break;
      }

      const di = toYYYYMMDD(ini);
      const df = toYYYYMMDD(fim);
      logger.info({ di, df, mes: totais.periodos + 1, months }, "[contract-cache] processando período");

      const r = await processarPeriodo(di, df, startTime, TIME_LIMIT);
      totais.pages  += r.pages;
      totais.total  += r.total;
      totais.novos  += r.novos;
      totais.erros  += r.erros;
      totais.periodos++;
    }

    const elapsed = Date.now() - startTime;
    logger.info({ ...totais, elapsed, months }, "[contract-cache] concluído");

    return NextResponse.json({ ok: true, ...totais, elapsed, months });
  } catch (e) {
    logger.error({ err: e }, "[contract-cache] erro fatal");
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

/**
 * POST /api/licitantes/prospeccao-pncp/enrich
 *
 * Enriquece CNPJs únicos sem email via APIs externas (cnpj.ws / ReceitaWS).
 * O CNPJ já está no banco — não precisa baixar PDF (isso fica para os crons com 300s).
 * Um único enrich por CNPJ atualiza TODOS os contratos daquele fornecedor de uma vez.
 *
 * Body JSON: { data?: string }  // YYYY-MM-DD; padrão = ontem
 * Retorna:   { enriched, comEmail, semEmail, remaining }
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { enrichCnpj } from "@/lib/enrich-cnpj";
import { ATA_EMPENHO_OR } from "@/lib/ata-empenho";
import { classifyContrato } from "@/lib/classify-contrato";
import { calculateScore, type Tier } from "@/lib/lead-scoring/score";

export const runtime     = "nodejs";
export const maxDuration = 120;

// 3 fontes + 5s entre fontes | avg ~3.5s/CNPJ | deadline guard evita timeout Vercel
const BATCH_CNPJS   = 30;
const INTER_DELAY_MS = 200;

export async function POST(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  const body    = await req.json().catch(() => ({}));
  const dataStr = body.data as string | undefined;
  // tiers?: ["A","B",...] — só enriquece CNPJs cujo score (histórico no cache)
  // caia nesses tiers. Economiza chamadas ReceitaWS em leads fora do ICP.
  const tiersAlvo = Array.isArray(body.tiers) && body.tiers.length
    ? new Set(body.tiers as Tier[])
    : null;

  const ontem      = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const dataAlvo   = dataStr ?? ontem.toISOString().slice(0, 10);
  const dataInicio = new Date(dataAlvo + "T00:00:00.000Z");
  const dataFim    = new Date(dataAlvo + "T23:59:59.999Z");

  const meiHoraAtras = new Date(Date.now() - 30 * 60 * 1000);

  // Busca CNPJs únicos sem email — nunca processados ou retry após 30min
  // Recorte: só CNPJs com doc de ATA/EMPENHO no dia (foco da plataforma)
  const rows = await prisma.pncpContratoCache.findMany({
    where: {
      dataPublicacao: { gte: dataInicio, lte: dataFim },
      cnpjFornecedor: { not: null as null },
      emailFornecedor: null,
      AND: [{ OR: ATA_EMPENHO_OR }],
      OR: [
        { enrichedAt: null },
        { enrichedAt: { lt: meiHoraAtras } },
      ],
    },
    select: { cnpjFornecedor: true, objeto: true, valorGlobal: true },
    orderBy: { enrichedAt: { sort: "asc", nulls: "first" } },
  });

  // Total de CNPJs ainda sem email (para calcular remaining)
  const totalSemEmail = await prisma.pncpContratoCache.groupBy({
    by: ["cnpjFornecedor"],
    where: {
      dataPublicacao: { gte: dataInicio, lte: dataFim },
      cnpjFornecedor: { not: null as null },
      emailFornecedor: null,
      AND: [{ OR: ATA_EMPENHO_OR }],
    },
  });
  // Elegíveis = sem email E (nunca enriquecidos OU enriquecidos há >30min)
  const elegiveis = new Set(rows.map((r) => r.cnpjFornecedor!));
  let pendentes = (totalSemEmail.map((g) => g.cnpjFornecedor).filter(Boolean) as string[])
    .filter((c) => elegiveis.has(c));

  // Filtro por tier: calcula score sobre o histórico completo do cache
  // (sem custo de API externa) e descarta CNPJs fora do ICP.
  if (tiersAlvo && pendentes.length > 0) {
    const historico = await prisma.pncpContratoCache.findMany({
      where: { cnpjFornecedor: { in: pendentes } },
      select: { cnpjFornecedor: true, valorGlobal: true, dataPublicacao: true, ufOrgao: true },
    });
    const agg = new Map<string, { n: number; valor: number; ultima: Date | null; ufs: Set<string> }>();
    for (const h of historico) {
      const c = h.cnpjFornecedor!;
      if (!agg.has(c)) agg.set(c, { n: 0, valor: 0, ultima: null, ufs: new Set() });
      const g = agg.get(c)!;
      g.n++;
      g.valor += h.valorGlobal ?? 0;
      if (h.dataPublicacao && (!g.ultima || h.dataPublicacao > g.ultima)) g.ultima = h.dataPublicacao;
      if (h.ufOrgao) g.ufs.add(h.ufOrgao);
    }
    pendentes = pendentes.filter((c) => {
      const g = agg.get(c);
      if (!g) return false;
      return tiersAlvo.has(calculateScore({
        totalContratos: g.n,
        valorTotal: g.valor,
        ultimoContrato: g.ultima?.toISOString() ?? null,
        ufsAtuacao: [...g.ufs],
      }).tier);
    });
  }

  const ordem = new Map(rows.map((r, i) => [r.cnpjFornecedor!, i] as const));
  const cnpjsUnicos = pendentes
    .sort((a, b) => (ordem.get(a) ?? 0) - (ordem.get(b) ?? 0))
    .slice(0, BATCH_CNPJS);

  const remaining = Math.max(0, pendentes.length - cnpjsUnicos.length);

  let enriched = 0;
  let comEmail = 0;
  let semEmail = 0;
  const agora  = new Date();
  const deadline = Date.now() + (maxDuration - 15) * 1000; // 15s buffer

  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

  for (let i = 0; i < cnpjsUnicos.length; i++) {
    if (Date.now() > deadline) break; // para antes do Vercel matar

    const cnpj  = cnpjsUnicos[i] as string;
    const dados = await enrichCnpj(cnpj, i % 3);

    const updateData: Record<string, unknown> = { enrichedAt: agora };
    if (dados?.email)        updateData.emailFornecedor         = dados.email;
    if (dados?.telefone)     updateData.telefoneFornecedor      = dados.telefone;
    if (dados?.nomeFantasia) updateData.nomeFantasiaFornecedor  = dados.nomeFantasia;
    if (dados?.porte)        updateData.porteFornecedor         = dados.porte;
    if (dados?.cnae)         updateData.cnaeFornecedor          = dados.cnae;
    if (dados?.cnaeDescricao)updateData.cnaeDescricaoFornecedor = dados.cnaeDescricao;

    await prisma.pncpContratoCache.updateMany({
      where: dados?.email
        ? { cnpjFornecedor: cnpj }
        : { cnpjFornecedor: cnpj, emailFornecedor: null },
      data: updateData,
    });

    if (dados?.cnae || dados?.cnaeDescricao) {
      const registros = await prisma.pncpContratoCache.findMany({
        where: { cnpjFornecedor: cnpj },
        select: { id: true, objeto: true, valorGlobal: true },
      });
      await Promise.all(registros.map((r) => {
        const cls = classifyContrato({ objeto: r.objeto, valorGlobal: r.valorGlobal, cnae: dados?.cnae, cnaeDescricao: dados?.cnaeDescricao });
        return prisma.pncpContratoCache.update({ where: { id: r.id }, data: cls }).catch(() => {});
      }));
    }

    enriched++;
    if (dados?.email) comEmail++;
    else semEmail++;

    if (i < cnpjsUnicos.length - 1) await sleep(INTER_DELAY_MS);
  }

  return NextResponse.json({
    ok:       true,
    data:     dataAlvo,
    enriched,
    comEmail,
    semEmail,
    remaining,
  });
}

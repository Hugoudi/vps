/**
 * GET /api/cron/pncp-precache
 *
 * Pré-aquece o histórico PNCP dos fornecedores prospectados.
 *
 * Problema que resolve: o pré-cache no envio do e-mail era fire-and-forget
 * dentro da lambda — morria quando a função respondia. O usuário clicava,
 * o /welcome não achava cache e fazia fetch ao vivo (30-120s de spinner).
 *
 * Aqui o trabalho é sequencial e resumível: a cada execução pega até
 * MAX_POR_RUN CNPJs prospectados cujo histórico ainda não foi buscado
 * (historicoCompletoEm IS NULL) e chama fetchAndCacheContratosFromPNCP.
 * Marcador por CNPJ → idempotente e retomável entre execuções.
 *
 * Capacidade: 3 CNPJs/run a cada 30min ≈ 140/dia — cobre o lote diário.
 * Protegido por CRON_SECRET.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { fetchAndCacheContratosFromPNCP } from "@/lib/pncp-contrato-cache";
import { checkCronAuth } from "@/lib/cron-auth";

export const runtime     = "nodejs";
export const maxDuration = 300;

const TIME_LIMIT_MS = 280_000; // margem de 20s sobre maxDuration
const MAX_POR_RUN   = 3;

export async function POST(req: NextRequest) { return GET(req); }

export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  const startTime = Date.now();

  // Fila 1: CNPJs prospectados (e-mail enviado) sem histórico completo
  const prospectados = await prisma.pncpContratoCache.findMany({
    where: {
      emailProspeccaoEnviadoEm: { not: null },
      historicoCompletoEm:      null,
      cnpjFornecedor:           { not: null },
    },
    select:   { cnpjFornecedor: true },
    distinct: ["cnpjFornecedor"],
    take:     MAX_POR_RUN,
  });

  // Fila 2: signups orgânicos — Organizations dos últimos 30 dias cujo CNPJ
  // ainda não tem histórico marcado (cobre o triggerPncpCacheFetch que morre
  // fire-and-forget quando a lambda do signup responde)
  const corte = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const organicos = await prisma.organization.findMany({
    where:  { cnpj: { not: null }, pncpCachedAt: null, createdAt: { gte: corte } },
    select: { id: true, cnpj: true },
    take:   Math.max(0, MAX_POR_RUN - prospectados.length),
  });

  const fila: Array<{ cnpj: string; orgId?: string }> = [
    ...prospectados.map((r) => ({ cnpj: r.cnpjFornecedor! })).filter((f) => f.cnpj),
    ...organicos.map((o) => ({ cnpj: o.cnpj!.replace(/\D/g, ""), orgId: o.id })),
  ];

  if (fila.length === 0) {
    return NextResponse.json({ ok: true, processados: 0, msg: "Fila vazia — todos os prospectados já têm histórico" });
  }

  const resultados: Array<{ cnpj: string; contratos: number; ms: number }> = [];

  for (const { cnpj: cnpjFornecedor, orgId } of fila) {
    if (!cnpjFornecedor) continue;
    if (Date.now() - startTime > TIME_LIMIT_MS) break;

    const ini = Date.now();
    // Marca o cache (prospects sempre têm ≥1 linha) e a Organization
    // (cobre CNPJs com zero contratos — sem linha para marcar)
    const marcar = () => Promise.all([
      prisma.pncpContratoCache.updateMany({
        where: { cnpjFornecedor },
        data:  { historicoCompletoEm: new Date() },
      }),
      orgId
        ? prisma.organization.update({ where: { id: orgId }, data: { pncpCachedAt: new Date() } })
        : Promise.resolve(),
    ]);
    try {
      const n = await fetchAndCacheContratosFromPNCP(cnpjFornecedor);
      await marcar();
      resultados.push({ cnpj: cnpjFornecedor, contratos: n, ms: Date.now() - ini });
    } catch (e: any) {
      console.error(`[pncp-precache] Falha no CNPJ ${cnpjFornecedor}:`, e?.message);
      // Marca mesmo com falha para não ficar em retry infinito — o welcome tem
      // fallback de fetch ao vivo, e um CNPJ que falha uma vez tende a falhar sempre.
      await marcar();
      resultados.push({ cnpj: cnpjFornecedor, contratos: -1, ms: Date.now() - ini });
    }
  }

  return NextResponse.json({
    ok:          true,
    processados: resultados.length,
    resultados,
    restantes:   Math.max(0, fila.length - resultados.length),
  });
}

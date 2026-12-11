/**
 * GET /api/cron/status-backfill
 *
 * Retorna o status atual do backfill de dados do PNCP.
 * Mostra quantos dias de dados existem, quantos faltam,
 * e se ja atingiu o minimo de 6 meses (180 dias).
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { checkCronAuth } from "@/lib/cron-auth";

export const runtime = "nodejs";

const MINIMO_DIAS = 180; // 6 meses

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  const hoje = new Date();
  const seisMesesAtras = new Date(hoje);
  seisMesesAtras.setDate(seisMesesAtras.getDate() - MINIMO_DIAS);

  // PncpContratoCache - cobertura de datas
  const contratoDatas = await prisma.pncpContratoCache.groupBy({
    by: ["dataPublicacao"],
    where: { dataPublicacao: { gte: seisMesesAtras } },
    _count: { dataPublicacao: true },
  });

  const datasUnicasContratos = new Set(contratoDatas.map(r => r.dataPublicacao.toISOString().slice(0, 10)));

  // MarketPrice - cobertura
  const marketPriceCount = await prisma.marketPrice.count({
    where: { createdAt: { gte: seisMesesAtras } },
  });

  // PcaMatch - cobertura
  const pcaCount = await prisma.pcaMatch.count({
    where: { createdAt: { gte: seisMesesAtras } },
  });

  // PncpNotification - alertas ativos
  const notificacoesCount = await prisma.pncpNotification.count({
    where: { createdAt: { gte: seisMesesAtras } },
  });

  // Verificar cobertura dia a dia
  const diasCobertos = datasUnicasContratos.size;
  const faltamDias = Math.max(0, MINIMO_DIAS - diasCobertos);

  // Data mais antiga e mais recente
  const maisAntiga = await prisma.pncpContratoCache.findFirst({
    where: { dataPublicacao: { gte: seisMesesAtras } },
    orderBy: { dataPublicacao: "asc" },
    select: { dataPublicacao: true },
  });

  const maisRecente = await prisma.pncpContratoCache.findFirst({
    orderBy: { dataPublicacao: "desc" },
    select: { dataPublicacao: true },
  });

  const totalContratos = await prisma.pncpContratoCache.count();

  return NextResponse.json({
    ok: true,
    meta: {
      hoje: hoje.toISOString().slice(0, 10),
      minimoDiasRequerido: MINIMO_DIAS,
      dataLimite: seisMesesAtras.toISOString().slice(0, 10),
    },
    pncpContratoCache: {
      totalRegistros: totalContratos,
      diasCobertosNoPeriodo: diasCobertos,
      faltamDias,
      coberturaMinimaAtingida: diasCobertos >= MINIMO_DIAS,
      dataMaisAntiga: maisAntiga?.dataPublicacao.toISOString().slice(0, 10) ?? null,
      dataMaisRecente: maisRecente?.dataPublicacao.toISOString().slice(0, 10) ?? null,
    },
    marketPrice: {
      totalRegistros: marketPriceCount,
    },
    pcaMatch: {
      totalRegistros: pcaCount,
    },
    pncpNotification: {
      totalRegistros: notificacoesCount,
    },
    recomendacao:
      diasCobertos >= MINIMO_DIAS
        ? "Cobertura minima de 6 meses atingida. Sistema pronto para Panorama."
        : `Backfill incompleto. Faltam ${faltamDias} dias de dados. Execute o cron de backfill.`,
  });
}

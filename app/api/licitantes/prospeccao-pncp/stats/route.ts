/**
 * GET /api/licitantes/prospeccao-pncp/stats
 *
 * Diagnóstico do cache de homologações para uma data.
 * Retorna breakdown por tipo, enriquecimento, email, valor.
 *
 * Query: ?data=YYYY-MM-DD (padrão: ontem)
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getYesterdayBrasil } from "@/lib/utils";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  const p       = req.nextUrl.searchParams;
  const dataStr = p.get("data") ?? getYesterdayBrasil();
  const dataInicio = new Date(dataStr + "T00:00:00.000Z");
  const dataFim    = new Date(dataStr + "T23:59:59.999Z");

  const where = { dataPublicacao: { gte: dataInicio, lte: dataFim } };

  // Todos os registros do dia (sem paginação — só aggregates)
  const [
    total,
    comEmail,
    comTelefone,
    enriquecidos,
    semFornecedor,
    porTipo,
    porUf,
    valoresStats,
  ] = await Promise.all([
    // Total geral
    prisma.pncpContratoCache.count({ where }),

    // Com email
    prisma.pncpContratoCache.count({ where: { ...where, emailFornecedor: { not: null } } }),

    // Com telefone
    prisma.pncpContratoCache.count({ where: { ...where, telefoneFornecedor: { not: null } } }),

    // Já enriquecidos (enrichedAt preenchido)
    prisma.pncpContratoCache.count({ where: { ...where, enrichedAt: { not: null } } }),

    // Sem CNPJ de fornecedor (dados incompletos)
    prisma.pncpContratoCache.count({ where: { ...where, cnpjFornecedor: null } }),

    // Breakdown por tipo
    prisma.pncpContratoCache.groupBy({
      by: ["tipoContratoId", "tipoContratoNome"],
      where,
      _count: { _all: true },
      _sum:   { valorGlobal: true },
      orderBy: { _count: { id: "desc" } },
    }),

    // Breakdown por UF (top 10)
    prisma.pncpContratoCache.groupBy({
      by: ["ufOrgao"],
      where,
      _count: { _all: true },
      orderBy: { _count: { id: "desc" } },
      take: 10,
    }),

    // Estatísticas de valor
    prisma.pncpContratoCache.aggregate({
      where,
      _sum:  { valorGlobal: true },
      _avg:  { valorGlobal: true },
      _max:  { valorGlobal: true },
      _min:  { valorGlobal: true },
    }),
  ]);

  // Tipos de alto valor (sinal real: contratos 1 + empenhos 9)
  const tiposSinalReal = [1, 9];
  const sinalReal = porTipo
    .filter((t) => tiposSinalReal.includes(t.tipoContratoId ?? -1))
    .reduce((acc, t) => acc + (t._count?._all ?? 0), 0);

  const sinalRealComEmail = await prisma.pncpContratoCache.count({
    where: {
      ...where,
      tipoContratoId: { in: tiposSinalReal },
      emailFornecedor: { not: null },
    },
  });

  return NextResponse.json({
    data:           dataStr,
    total,
    enriquecidos,
    pctEnriquecidos: total > 0 ? Math.round((enriquecidos / total) * 100) : 0,
    comEmail,
    pctComEmail:    total > 0 ? Math.round((comEmail / total) * 100) : 0,
    comTelefone,
    semFornecedor,

    // Sinal real (contratos + empenhos)
    sinalReal,
    pctSinalReal:       total > 0 ? Math.round((sinalReal / total) * 100) : 0,
    sinalRealComEmail,
    pctSinalRealComEmail: sinalReal > 0 ? Math.round((sinalRealComEmail / sinalReal) * 100) : 0,

    // Breakdown por tipo
    porTipo: porTipo.map((t) => ({
      id:       t.tipoContratoId,
      nome:     t.tipoContratoNome ?? "Desconhecido",
      total:    t._count?._all ?? 0,
      valor:    t._sum?.valorGlobal ?? 0,
      eSinalReal: tiposSinalReal.includes(t.tipoContratoId ?? -1),
    })),

    // Top UFs
    porUf: porUf.map((u) => ({
      uf:    u.ufOrgao ?? "—",
      total: u._count?._all ?? 0,
    })),

    // Valores
    valorTotal: valoresStats._sum.valorGlobal ?? 0,
    valorMedio: valoresStats._avg.valorGlobal ?? 0,
    valorMax:   valoresStats._max.valorGlobal ?? 0,
    valorMin:   valoresStats._min.valorGlobal ?? 0,
  });
}

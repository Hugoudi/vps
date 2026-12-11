/**
 * GET /api/licitantes/prospeccao-pncp/emails-enviados
 *
 * Retorna os contratos cujo email de prospecção já foi enviado,
 * ordenados do mais recente para o mais antigo.
 *
 * Query params:
 *   data  — filtra por data de publicação (YYYY-MM-DD)
 *   page  — página (padrão 1)
 *   limit — itens por página (padrão 50, máx 100)
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

function fmtCurrency(v?: number | null) {
  if (v == null || Number.isNaN(v)) return "—";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(v);
}

function fmtCnpj(cnpj?: string | null) {
  if (!cnpj) return "—";
  const c = cnpj.replace(/\D/g, "");
  if (c.length !== 14) return cnpj;
  return `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12, 14)}`;
}

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  const p = req.nextUrl.searchParams;
  const dataStr = p.get("data");
  const page = Math.max(1, parseInt(p.get("page") ?? "1") || 1);
  const limit = Math.max(10, Math.min(100, parseInt(p.get("limit") ?? "50") || 50));

  const where: any = {
    emailProspeccaoEnviadoEm: { not: null },
  };

  if (dataStr) {
    const dataInicio = new Date(dataStr + "T00:00:00.000Z");
    const dataFim = new Date(dataStr + "T23:59:59.999Z");
    where.dataPublicacao = { gte: dataInicio, lte: dataFim };
  }

  const [rows, total] = await Promise.all([
    prisma.pncpContratoCache.findMany({
      where,
      orderBy: { emailProspeccaoEnviadoEm: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.pncpContratoCache.count({ where }),
  ]);

  const data = rows.map((row) => ({
    id: row.id,
    numeroControlePNCP: row.numeroControlePNCP,
    numeroContratoEmpenho: row.numeroContratoEmpenho,
    objeto: row.objeto,
    valorGlobal: row.valorGlobal,
    valorGlobalFmt: fmtCurrency(row.valorGlobal),
    dataPublicacao: row.dataPublicacao?.toISOString().slice(0, 10) ?? null,
    emailProspeccaoEnviadoEm: row.emailProspeccaoEnviadoEm?.toISOString() ?? null,
    email: row.emailFornecedor || row.pdfEmailExtraido || null,
    cnpjFornecedor: fmtCnpj(row.cnpjFornecedor),
    nomeFornecedor: row.nomeFornecedor,
    nomeFantasiaFornecedor: row.nomeFantasiaFornecedor,
    orgao: row.nomeOrgao,
    uf: row.ufOrgao,
    municipio: row.municipioOrgao,
    urlContrato: row.urlContrato,
  }));

  return NextResponse.json({
    data,
    total,
    page,
    totalPaginas: Math.ceil(total / limit) || 1,
  });
}

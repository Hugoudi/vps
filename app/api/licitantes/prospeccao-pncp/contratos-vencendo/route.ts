/**
 * GET /api/licitantes/prospeccao-pncp/contratos-vencendo
 *
 * Contratos com vigência expirando nos próximos N dias.
 * Representa oportunidade: o órgão precisará abrir nova licitação.
 *
 * Query params:
 *   dias   = janela em dias (padrão: 90)
 *   uf     = filtro por UF (opcional)
 *   limite = máximo de resultados (padrão: 100)
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  const { searchParams } = new URL(req.url);
  const dias   = Math.min(Number(searchParams.get("dias")   ?? 90),  365);
  const uf     = searchParams.get("uf") ?? undefined;
  const limite = Math.min(Number(searchParams.get("limite") ?? 100), 500);

  const hoje   = new Date();
  const limite_data = new Date(Date.now() + dias * 24 * 60 * 60 * 1000);

  const rows = await prisma.pncpContratoCache.findMany({
    where: {
      dataVigenciaFim: {
        gte: hoje,
        lte: limite_data,
      },
      tipoContratoId: { in: [1, 9] }, // Contrato e Nota de Empenho
      cnpjFornecedor: { not: null },
      ...(uf ? { ufOrgao: uf } : {}),
    },
    select: {
      cnpjFornecedor:          true,
      nomeFornecedor:          true,
      nomeFantasiaFornecedor:  true,
      emailFornecedor:         true,
      telefoneFornecedor:      true,
      cnpjOrgao:               true,
      nomeOrgao:               true,
      ufOrgao:                 true,
      municipioOrgao:          true,
      objeto:                  true,
      valorGlobal:             true,
      dataVigenciaFim:         true,
      numeroControlePNCP:      true,
    },
    orderBy: { dataVigenciaFim: "asc" },
    take:    limite,
  });

  const data = rows.map(r => ({
    fornecedor: {
      cnpj:         r.cnpjFornecedor,
      nome:         r.nomeFornecedor,
      nomeFantasia: r.nomeFantasiaFornecedor,
      email:        r.emailFornecedor,
      telefone:     r.telefoneFornecedor,
    },
    orgao: {
      cnpj:      r.cnpjOrgao,
      nome:      r.nomeOrgao,
      uf:        r.ufOrgao,
      municipio: r.municipioOrgao,
    },
    objeto:          r.objeto,
    valorGlobal:     r.valorGlobal,
    dataVigenciaFim: r.dataVigenciaFim?.toISOString() ?? null,
    diasRestantes:   r.dataVigenciaFim
      ? Math.ceil((r.dataVigenciaFim.getTime() - hoje.getTime()) / (1000 * 60 * 60 * 24))
      : null,
    numeroControlePNCP: r.numeroControlePNCP,
  }));

  return NextResponse.json({ data, dias });
}

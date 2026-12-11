/**
 * GET /api/licitantes/prospeccao-pncp/vencedores-recorrentes
 *
 * Retorna empresas que ganham repetidamente contratos do mesmo órgão.
 * Usado na aba "Inteligência Competitiva" do frontend.
 *
 * Query params:
 *   dias     = lookback em dias (padrão: 180)
 *   minVotos = mínimo de contratos ganhos no período (padrão: 2)
 *   uf       = filtro por UF do órgão (opcional)
 *   limite   = máximo de resultados (padrão: 50)
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  const { searchParams } = new URL(req.url);
  const dias     = Math.min(Number(searchParams.get("dias")     ?? 180), 730);
  const minVotos = Math.max(Number(searchParams.get("minVotos") ?? 2),   1);
  const uf       = searchParams.get("uf") ?? undefined;
  const limite   = Math.min(Number(searchParams.get("limite")   ?? 50),  200);

  const desde = new Date(Date.now() - dias * 24 * 60 * 60 * 1000);

  // Busca agrupado por (fornecedor + órgão) com ≥ minVotos contratos
  const raw = await prisma.pncpContratoCache.groupBy({
    by: ["cnpjFornecedor", "cnpjOrgao"],
    where: {
      cnpjFornecedor: { not: null },
      cnpjOrgao:      { not: null },
      dataPublicacao: { gte: desde },
      tipoContratoId: { in: [1, 9] }, // Contrato e Nota de Empenho = sinal real
      ...(uf ? { ufOrgao: uf } : {}),
    },
    _count:  { id: true },
    _sum:    { valorGlobal: true },
    _max:    { dataPublicacao: true },
    having:  { id: { _count: { gte: minVotos } } },
    orderBy: { _count: { id: "desc" } },
    take:    limite,
  });

  if (raw.length === 0) return NextResponse.json({ data: [] });

  // Busca nomes dos fornecedores e órgãos para os IDs encontrados
  const cnpjsForn  = [...new Set(raw.map(r => r.cnpjFornecedor!))];
  const cnpjsOrgao = [...new Set(raw.map(r => r.cnpjOrgao!))];

  const [fornecedores, orgaos] = await Promise.all([
    prisma.pncpContratoCache.findMany({
      where:  { cnpjFornecedor: { in: cnpjsForn } },
      select: {
        cnpjFornecedor:         true,
        nomeFornecedor:         true,
        nomeFantasiaFornecedor: true,
        emailFornecedor:        true,
        telefoneFornecedor:     true,
        cnaeFornecedor:         true,
        cnaeDescricaoFornecedor:true,
        porteFornecedor:        true,
      },
      distinct: ["cnpjFornecedor"],
    }),
    prisma.pncpContratoCache.findMany({
      where:  { cnpjOrgao: { in: cnpjsOrgao } },
      select: { cnpjOrgao: true, nomeOrgao: true, ufOrgao: true, municipioOrgao: true },
      distinct: ["cnpjOrgao"],
    }),
  ]);

  const fornMap  = new Map<string, any>(fornecedores.map(f => [f.cnpjFornecedor, f] as [string, any]));
  const orgaoMap = new Map<string, any>(orgaos.map(o => [o.cnpjOrgao, o] as [string, any]));

  const data = raw.map(r => ({
    fornecedor: {
      cnpj:         r.cnpjFornecedor,
      nome:         fornMap.get(r.cnpjFornecedor!)?.nomeFornecedor ?? null,
      nomeFantasia: fornMap.get(r.cnpjFornecedor!)?.nomeFantasiaFornecedor ?? null,
      email:        fornMap.get(r.cnpjFornecedor!)?.emailFornecedor ?? null,
      telefone:     fornMap.get(r.cnpjFornecedor!)?.telefoneFornecedor ?? null,
      cnae:         fornMap.get(r.cnpjFornecedor!)?.cnaeFornecedor ?? null,
      cnaeDescricao:fornMap.get(r.cnpjFornecedor!)?.cnaeDescricaoFornecedor ?? null,
      porte:        fornMap.get(r.cnpjFornecedor!)?.porteFornecedor ?? null,
    },
    orgao: {
      cnpj:      r.cnpjOrgao,
      nome:      orgaoMap.get(r.cnpjOrgao!)?.nomeOrgao ?? null,
      uf:        orgaoMap.get(r.cnpjOrgao!)?.ufOrgao ?? null,
      municipio: orgaoMap.get(r.cnpjOrgao!)?.municipioOrgao ?? null,
    },
    totalContratos: r._count.id,
    valorTotal:     r._sum.valorGlobal ?? 0,
    ultimoContrato: r._max.dataPublicacao?.toISOString() ?? null,
  }));

  return NextResponse.json({ data, dias, minVotos });
}

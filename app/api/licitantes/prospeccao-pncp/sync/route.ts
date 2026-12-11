/**
 * POST /api/licitantes/prospeccao-pncp/sync
 *
 * Busca UMA página do PNCP para uma data e salva no banco (upsert).
 * Chamar em loop até paginasRestantes = 0.
 *
 * Body: { data?: string, pagina?: number }
 * Retorna: { saved, totalRegistros, totalPaginas, pagina, paginasRestantes }
 */

import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { classifyContrato } from "@/lib/classify-contrato";
import { getYesterdayBrasil } from "@/lib/utils";

export const runtime     = "nodejs";
export const maxDuration = 300;

function pncpContratoUrl(n: string | null | undefined): string | null {
  if (!n) return null;
  const m = n.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return `https://pncp.gov.br/app/contratos/${m[1]}/${m[3]}/${parseInt(m[2], 10)}`;
}

export async function POST(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  const body   = await req.json().catch(() => ({}));
  const dataStr = (body.data as string | undefined) ?? getYesterdayBrasil();
  const pagina  = Math.max(1, parseInt(body.pagina ?? "1") || 1);
  const uf      = (body.uf as string | undefined) ?? "";

  const dataFmt = dataStr.replace(/-/g, "");
  const url = `https://pncp.gov.br/api/consulta/v1/contratos?dataInicial=${dataFmt}&dataFinal=${dataFmt}&pagina=${pagina}&tamanhoPagina=100${uf ? `&uf=${uf}` : ""}`;

  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(25000),
  }).catch(() => null);

  if (!res || res.status === 204 || !res.ok) {
    return NextResponse.json({ saved: 0, totalRegistros: 0, totalPaginas: 1, pagina, paginasRestantes: 0 });
  }

  const j = await res.json().catch(() => null);
  const items: any[] = j?.data ?? [];
  const totalRegistros: number = j?.totalRegistros ?? 0;
  const totalPaginas:   number = j?.totalPaginas   ?? 1;

  let saved = 0;
  await Promise.all(items.map(async (c: any) => {
    const numeroControlePNCP = c.numeroControlePNCP;
    if (!numeroControlePNCP) return;
    try {
      await prisma.pncpContratoCache.upsert({
        where:  { numeroControlePNCP },
        update: {},
        create: {
          id:                      randomUUID(),
          numeroControlePNCP,
          dataPublicacao:           c.dataPublicacaoPncp ? new Date(c.dataPublicacaoPncp) : new Date(dataStr),
          tipoContratoId:           c.tipoContrato?.id          ?? null,
          tipoContratoNome:         c.tipoContrato?.nome        ?? null,
          cnpjFornecedor:           c.niFornecedor?.replace(/\D/g, "") ?? null,
          nomeFornecedor:           c.nomeRazaoSocialFornecedor  ?? null,
          cnpjOrgao:                c.orgaoEntidade?.cnpj        ?? null,
          nomeOrgao:                c.orgaoEntidade?.razaoSocial ?? null,
          ufOrgao:                  c.orgaoEntidade?.ufSigla     ?? c.unidadeOrgao?.ufSigla ?? null,
          municipioOrgao:           c.unidadeOrgao?.municipioNome ?? null,
          objeto:                   c.objetoContrato             ?? null,
          valorGlobal:              c.valorGlobal                ?? null,
          dataVigenciaInicio:       c.dataVigenciaInicio ? new Date(c.dataVigenciaInicio) : null,
          dataVigenciaFim:          c.dataVigenciaFim   ? new Date(c.dataVigenciaFim)   : null,
          numeroContratoEmpenho:    c.numeroContratoEmpenho      ?? null,
          numeroControlePncpCompra: c.numeroControlePncpCompra   ?? null,
          processo:                 c.processo                   ?? null,
          urlContrato:              pncpContratoUrl(c.numeroControlePNCP),
          ...classifyContrato({ objeto: c.objetoContrato ?? null, valorGlobal: c.valorGlobal ?? null, cnae: null, cnaeDescricao: null }),
        },
      });
      saved++;
    } catch { /* ignora duplicatas */ }
  }));

  return NextResponse.json({
    saved,
    totalRegistros,
    totalPaginas,
    pagina,
    paginasRestantes: Math.max(0, totalPaginas - pagina),
  });
}

/**
 * GET /api/cron/pncp-backfill-historico
 *
 * Detecta a data mais antiga dos últimos JANELA_DIAS sem dados no banco
 * e busca TODOS os contratos daquele dia do PNCP (todas as páginas).
 *
 * Design: 1 data por execução, roda a cada 30 min → 180 dias em ~4 dias.
 * Após o banco estar completo, cada run retorna { ok: true, status: "completo" }.
 */

import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/db";
import { classifyContrato } from "@/lib/classify-contrato";
import { checkCronAuth } from "@/lib/cron-auth";

export const runtime     = "nodejs";
export const maxDuration = 300; // 5 min para buscar todas as páginas de 1 dia

const JANELA_DIAS = 365; // lookback em dias
const PAGE_SIZE   = 100;

function toYYYYMMDD(d: Date) {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}

function pncpContratoUrl(ctrl: string | null | undefined): string | null {
  if (!ctrl) return null;
  const m = ctrl.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return `https://pncp.gov.br/app/contratos/${m[1]}/${m[3]}/${parseInt(m[2], 10)}`;
}

async function fetchPagina(dataFmt: string, pagina: number) {
  const url = `https://pncp.gov.br/api/consulta/v1/contratos?dataInicial=${dataFmt}&dataFinal=${dataFmt}&pagina=${pagina}&tamanhoPagina=${PAGE_SIZE}`;
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(25000),
    });
    if (res.status === 204) return { data: [], totalPaginas: 0 };
    if (!res.ok) return null;
    const j = await res.json().catch(() => null);
    return j ? { data: j.data ?? [], totalPaginas: j.totalPaginas ?? 1, totalRegistros: j.totalRegistros ?? 0 } : null;
  } catch { return null; }
}

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  // Monta lista de datas a cobrir (do mais antigo para o mais recente)
  const hoje = new Date();
  const datas: string[] = [];
  for (let i = JANELA_DIAS; i >= 1; i--) {
    const d = new Date(hoje);
    d.setDate(d.getDate() - i);
    datas.push(d.toISOString().slice(0, 10));
  }

  // Descobre quais datas já têm dados
  const rows = await prisma.pncpContratoCache.findMany({
    where: {
      dataPublicacao: {
        gte: new Date(Date.now() - JANELA_DIAS * 24 * 60 * 60 * 1000),
      },
    },
    select: { dataPublicacao: true },
    distinct: ["dataPublicacao"],
  });

  const datasComDados = new Set(rows.map(r => r.dataPublicacao.toISOString().slice(0, 10)));
  const datasAusentes = datas.filter(d => !datasComDados.has(d));

  if (datasAusentes.length === 0) {
    return NextResponse.json({ ok: true, status: "completo", janela: JANELA_DIAS });
  }

  // Busca a data mais antiga ausente
  const dataAlvo = datasAusentes[0];
  const dataFmt  = dataAlvo.replace(/-/g, "");

  // Busca todas as páginas desta data
  let pagina        = 1;
  let totalPaginas  = 1;
  let totalSaved    = 0;
  let totalRegistros = 0;

  const startTime = Date.now();
  const TIME_LIMIT_MS = 270_000; // 4.5 min (maxDuration=300s, margem de 30s)

  while (pagina <= totalPaginas) {
    if (Date.now() - startTime > TIME_LIMIT_MS) {
      return NextResponse.json({
        ok:             true,
        status:         "timeout",
        data:           dataAlvo,
        saved:          totalSaved,
        totalRegistros,
        totalPaginas,
        paginasProcessadas: pagina - 1,
        restantes:      datasAusentes.length - 1,
        msg:            "Timeout — dia parcialmente processado, continue chamando",
      });
    }
    const resultado = await fetchPagina(dataFmt, pagina);
    if (!resultado) break;

    if (pagina === 1) {
      totalPaginas   = resultado.totalPaginas;
      totalRegistros = resultado.totalRegistros ?? 0;
    }
    if (resultado.data.length === 0) break;

    // Upserts em lotes paralelos de 50 para evitar timeout
    const UPSERT_BATCH = 50;
    for (let i = 0; i < resultado.data.length; i += UPSERT_BATCH) {
      const batch = resultado.data.slice(i, i + UPSERT_BATCH);
      await Promise.all(batch.map(async (c: any) => {
        const numeroControlePNCP = c.numeroControlePNCP;
        if (!numeroControlePNCP) return;
        try {
          await prisma.pncpContratoCache.upsert({
            where:  { numeroControlePNCP },
            update: {},
            create: {
              id:                       randomUUID(),
              numeroControlePNCP,
              dataPublicacao:           c.dataPublicacaoPncp ? new Date(c.dataPublicacaoPncp) : new Date(dataAlvo),
              tipoContratoId:           c.tipoContrato?.id           ?? null,
              tipoContratoNome:         c.tipoContrato?.nome         ?? null,
              cnpjFornecedor:           c.niFornecedor?.replace(/\D/g, "") ?? null,
              nomeFornecedor:           c.nomeRazaoSocialFornecedor   ?? null,
              cnpjOrgao:                c.orgaoEntidade?.cnpj         ?? null,
              nomeOrgao:                c.orgaoEntidade?.razaoSocial  ?? null,
              ufOrgao:                  c.orgaoEntidade?.ufSigla      ?? c.unidadeOrgao?.ufSigla ?? null,
              municipioOrgao:           c.unidadeOrgao?.municipioNome ?? null,
              objeto:                   c.objetoContrato              ?? null,
              valorGlobal:              c.valorGlobal                 ?? null,
              dataVigenciaInicio:       c.dataVigenciaInicio ? new Date(c.dataVigenciaInicio) : null,
              dataVigenciaFim:          c.dataVigenciaFim   ? new Date(c.dataVigenciaFim)   : null,
              numeroContratoEmpenho:    c.numeroContratoEmpenho       ?? null,
              numeroControlePncpCompra: c.numeroControlePncpCompra    ?? null,
              processo:                 c.processo                    ?? null,
              urlContrato:              pncpContratoUrl(c.numeroControlePNCP),
              ...classifyContrato({ objeto: c.objetoContrato ?? null, valorGlobal: c.valorGlobal ?? null, cnae: null, cnaeDescricao: null }),
            },
          });
          totalSaved++;
        } catch { /* duplicata — ignora */ }
      }));
    }

    pagina++;
  }

  return NextResponse.json({
    ok:             true,
    status:         "backfill",
    data:           dataAlvo,
    saved:          totalSaved,
    totalRegistros,
    totalPaginas,
    restantes:      datasAusentes.length - 1,
  });
}

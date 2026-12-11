/**
 * POST /api/competitors/deep-scan
 * Body: { termo, uf?, dataInicio?, dataFim? }
 *
 * Varredura profunda sem limite de UI:
 * - Processa TODOS os contratos do período (sem corte de 2000)
 * - Salva cada detalhe no cache PncpContractDetail
 * - Retorna { processados, novos, jaExistiam, total }
 *
 * Chamado pelo botão "Scan Completo" na UI ou via cron para termos populares.
 * maxDuration=55s: processa o máximo possível em cada chamada.
 * Chamadas sucessivas continuam de onde pararam (contratos já cacheados são pulados).
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const maxDuration = 55;

const PNCP_SEARCH = "https://pncp.gov.br/api/search/";
const PNCP_API = "https://pncp.gov.br/api/pncp/v1";

async function searchContratos(termo: string, pagina: number, tamPagina = 50): Promise<{ items: any[]; total: number }> {
  try {
    const params = new URLSearchParams({ q: termo, tipos_documento: "contrato", ordenacao: "-data", pagina: String(pagina), tam_pagina: String(tamPagina) });
    const res = await fetch(`${PNCP_SEARCH}?${params}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return { items: [], total: 0 };
    const j = await res.json().catch(() => null);
    if (!j) return { items: [], total: 0 };
    return { items: j.items ?? [], total: j.total ?? 0 };
  } catch { return { items: [], total: 0 }; }
}

function parseNumeroControle(ctrl: string): { cnpj: string; ano: number; seq: number } | null {
  const m = ctrl.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return { cnpj: m[1], seq: parseInt(m[2], 10), ano: parseInt(m[3], 10) };
}

async function fetchContratoDetalhe(cnpj: string, ano: number, seq: number): Promise<any | null> {
  try {
    const res = await fetch(`${PNCP_API}/orgaos/${cnpj}/contratos/${ano}/${seq}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch { return null; }
}

export async function POST(req: NextRequest) {
  const startTime = Date.now();
  const [, err] = await requirePermission("canViewProposals");
  if (err) return err;

  const body = await req.json().catch(() => ({}));
  const termo = (body.termo ?? "").trim();
  const uf = (body.uf ?? "").trim().toUpperCase();
  const hoje = new Date();
  const since = body.dataInicio ? new Date(body.dataInicio + "T00:00:00") : new Date(hoje.getFullYear() - 1, 0, 1);
  const until = body.dataFim ? new Date(body.dataFim + "T23:59:59") : hoje;

  if (termo.length < 2) {
    return NextResponse.json({ error: "Informe um termo com mínimo 2 caracteres" }, { status: 400 });
  }

  try {
    logger.info({ termo, uf }, "[deep-scan] iniciando varredura profunda");

    // 1. Coleta todos os contratos da Search API
    const TAM = 50;
    const allItems: any[] = [];
    const seen = new Set<string>();

    const first = await searchContratos(termo, 1, TAM);
    for (const it of first.items) {
      const k = it.numero_controle_pncp ?? "";
      if (k && !seen.has(k)) { seen.add(k); allItems.push(it); }
    }
    const totalApiPages = Math.ceil(first.total / TAM);
    const remainingPages = Array.from({ length: Math.max(0, totalApiPages - 1) }, (_, i) => i + 2);

    const LOTE_PG = 20;
    for (let i = 0; i < remainingPages.length; i += LOTE_PG) {
      if (Date.now() - startTime > 25_000) break; // metade do tempo para search
      const settled = await Promise.allSettled(
        remainingPages.slice(i, i + LOTE_PG).map(p => searchContratos(termo, p, TAM))
      );
      for (const r of settled) {
        if (r.status === "fulfilled") {
          for (const it of r.value.items) {
            const k = it.numero_controle_pncp ?? "";
            if (k && !seen.has(k)) { seen.add(k); allItems.push(it); }
          }
        }
      }
    }

    // 2. Filtra por UF e data
    const sinceMs = since.getTime();
    const untilMs = until.getTime();
    const filtrados = allItems.filter((it: any) => {
      if (uf && (it.uf ?? "") !== uf) return false;
      const d = it.data_assinatura || it.data_publicacao_pncp;
      if (d) {
        const ts = new Date(d).getTime();
        if (ts < sinceMs || ts > untilMs) return false;
      }
      return true;
    });

    // 3. Verifica quais já estão em cache
    const todosControles = filtrados.map((it: any) => it.numero_controle_pncp ?? "").filter(Boolean) as string[];
    const jaExistentes = await prisma.pncpContractDetail.findMany({
      where: { numeroControle: { in: todosControles } },
      select: { numeroControle: true },
    });
    const jaExistemSet = new Set(jaExistentes.map(c => c.numeroControle));
    const pendentes = filtrados.filter((it: any) => {
      const ctrl = it.numero_controle_pncp ?? "";
      return ctrl && !jaExistemSet.has(ctrl);
    });

    logger.info({ total: filtrados.length, jaCache: jaExistemSet.size, pendentes: pendentes.length }, "[deep-scan] análise de cache");

    // 4. Busca detalhes dos pendentes e salva no cache
    const LOTE_DET = 20;
    let processados = 0;
    const toSave: any[] = [];
    const seenCtrl = new Set<string>();

    for (let i = 0; i < pendentes.length; i += LOTE_DET) {
      if (Date.now() - startTime > 50_000) break;
      const lote = pendentes.slice(i, i + LOTE_DET);
      await Promise.allSettled(
        lote.map(async (item: any) => {
          const ctrl = item.numero_controle_pncp ?? "";
          if (!ctrl || seenCtrl.has(ctrl)) return;
          seenCtrl.add(ctrl);
          const parsed = parseNumeroControle(ctrl);
          if (!parsed) return;
          const det = await fetchContratoDetalhe(parsed.cnpj, parsed.ano, parsed.seq);

          const cnpjForn = (det?.niFornecedor ?? "").replace(/\D/g, "") || null;
          processados++;
          toSave.push({
            numeroControle: ctrl,
            cnpjFornecedor: cnpjForn || null,
            nomeFornecedor: det?.nomeRazaoSocialFornecedor ?? null,
            valor: Number(det?.valorGlobal ?? item.valor_global ?? 0) || null,
            dataAssinatura: det?.dataAssinatura ?? item.data_assinatura ?? null,
            objeto: (item.description ?? det?.objetoContrato ?? "").slice(0, 200) || null,
            modalidade: det?.modalidadeContratacao?.descricao ?? null,
            cnpjOrgao: parsed.cnpj,
            nomeOrgao: item.orgao_nome ?? null,
            uf: (item.uf ?? "BR").toUpperCase(),
          });
        })
      );
    }

    // 5. Persiste em lotes de 100
    let salvos = 0;
    for (let i = 0; i < toSave.length; i += 100) {
      const lote = toSave.slice(i, i + 100);
      await prisma.$transaction(
        lote.map(c =>
          prisma.pncpContractDetail.upsert({
            where: { numeroControle: c.numeroControle },
            update: { cnpjFornecedor: c.cnpjFornecedor, nomeFornecedor: c.nomeFornecedor, valor: c.valor, dataAssinatura: c.dataAssinatura, objeto: c.objeto, cnpjOrgao: c.cnpjOrgao, nomeOrgao: c.nomeOrgao, uf: c.uf, updatedAt: new Date() },
            create: c,
          })
        )
      );
      salvos += lote.length;
    }

    const duration = Date.now() - startTime;
    const coberturaPct = filtrados.length > 0
      ? Math.round(((jaExistemSet.size + processados) / filtrados.length) * 100)
      : 100;

    logger.info({ termo, uf, totalSearch: allItems.length, filtrados: filtrados.length, jaCache: jaExistemSet.size, processados, salvos, coberturaPct, durationMs: duration }, "[deep-scan] concluído");

    return NextResponse.json({
      termo,
      uf: uf || "Todas",
      totalEncontrados: allItems.length,
      filtrados: filtrados.length,
      jaExistiam: jaExistemSet.size,
      novosProcessados: processados,
      salvoNoCache: salvos,
      pendentesRestantes: Math.max(0, pendentes.length - processados),
      coberturaPct,
      completo: pendentes.length <= processados,
      tempoMs: duration,
      mensagem: coberturaPct === 100
        ? `Varredura completa! ${filtrados.length} contratos com "${termo}"${uf ? ` em ${uf}` : ""} 100% cacheados.`
        : `${coberturaPct}% cacheado. Execute novamente para continuar (${Math.max(0, pendentes.length - processados)} contratos restantes).`,
    });

  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Erro no deep-scan";
    logger.error({ err: message }, "[deep-scan] erro");
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

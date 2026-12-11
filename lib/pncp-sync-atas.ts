/**
 * Núcleo do sync de ATAs de Registro de Preços do PNCP.
 *
 * Usado por:
 *   - POST /api/licitantes/prospeccao-pncp/sync-atas (manual, admin)
 *   - GET  /api/cron/atas-sync (automático diário)
 *
 * Pipeline por ata:
 *   1. GET /consulta/v1/atas/atualizacao?dataInicial=...&dataFinal=...
 *      (atualizadas no período → filtra dataPublicacaoPncp === dia)
 *   2. Parse numeroControlePNCPCompra → cnpj/ano/seq da compra vinculada
 *   3. GET /pncp/v1/orgaos/{cnpj}/compras/{ano}/{seq}/itens
 *   4. Para cada item com temResultado=true:
 *      GET .../itens/{n}/resultados  (fornecedor vencedor)
 *   5. Upsert no PncpContratoCache (1 registro por fornecedor por ata)
 */

import { randomUUID } from "crypto";
import { prisma } from "@/lib/db";
import { classifyContrato } from "@/lib/classify-contrato";

const PNCP_CONSULTA = "https://pncp.gov.br/api/consulta/v1";
const PNCP_INTERNO  = "https://pncp.gov.br/api/pncp/v1";

const ATA_TIPO_ID   = 99;
const ATA_TIPO_NOME = "Ata de Registro de Preços";

function parseDate(value: string): Date | undefined {
  if (!value) return undefined;
  if (/^\d{8}$/.test(value)) {
    const y = Number(value.slice(0, 4));
    const m = Number(value.slice(4, 6)) - 1;
    const d = Number(value.slice(6, 8));
    return new Date(y, m, d);
  }
  const d = new Date(value);
  return isNaN(d.getTime()) ? undefined : d;
}

/** Parse "18457226000181-1-000015/2023" → { cnpj: "18457226000181", ano: "2023", seq: 15 } */
function parseCompraKey(key: string): { cnpj: string; ano: string; seq: number } | null {
  const m = key.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return { cnpj: m[1], ano: m[3], seq: parseInt(m[2], 10) };
}

async function pncpGet(url: string): Promise<any> {
  try {
    const r = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) return null;
    return r.json().catch(() => null);
  } catch {
    return null;
  }
}

export interface SyncAtasResult {
  saved: number;
  totalRegistros: number;
  totalPaginas: number;
  pagina: number;
  paginasRestantes: number;
  fornecedoresExtraidos: number;
  erro?: string;
}

export async function syncAtasPagina(dataStr: string, pagina: number): Promise<SyncAtasResult> {
  const dataFmt = dataStr.replace(/-/g, "");

  // /atas?dataInicial/dataFinal filtra por VIGÊNCIA (retorna todas as atas
  // ativas na data — centenas de milhares). /atas/atualizacao filtra por
  // dataAtualizacaoGlobal — ainda traz atas velhas alteradas no dia, então
  // filtramos client-side por dataPublicacaoPncp === dia alvo.
  const url = `${PNCP_CONSULTA}/atas/atualizacao?dataInicial=${dataFmt}&dataFinal=${dataFmt}&pagina=${pagina}&tamanhoPagina=50`;
  const j = await pncpGet(url);
  if (!j) {
    return {
      saved: 0, totalRegistros: 0, totalPaginas: 0, pagina,
      paginasRestantes: 0, fornecedoresExtraidos: 0,
      erro: "PNCP não respondeu (instabilidade/limite) — tentar novamente",
    };
  }
  const items: any[] = (j.data ?? []).filter(
    (a: any) => a.dataPublicacaoPncp === dataStr && !a.cancelado
  );
  const totalRegistros: number = j.totalRegistros ?? 0;
  const totalPaginas:   number = j.totalPaginas   ?? 1;

  if (items.length === 0) {
    return {
      saved: 0, totalRegistros, totalPaginas, pagina,
      paginasRestantes: Math.max(0, totalPaginas - pagina),
      fornecedoresExtraidos: 0,
    };
  }

  let saved = 0;
  let fornecedoresExtraidos = 0;

  await Promise.all(items.map(async (ata: any) => {
    const numeroControleAta    = ata.numeroControlePNCPAta;
    const numeroControleCompra = ata.numeroControlePNCPCompra;
    if (!numeroControleAta || !numeroControleCompra) return;

    const parsed = parseCompraKey(numeroControleCompra);
    if (!parsed) return;

    const itensUrl = `${PNCP_INTERNO}/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/itens`;
    const itensRaw = await pncpGet(itensUrl);
    const itens: any[] = Array.isArray(itensRaw) ? itensRaw : [];
    if (itens.length === 0) return;

    const itensComResultado = itens.filter((it) => it.temResultado);
    if (itensComResultado.length === 0) return;

    const fornecedoresMap = new Map<string, { cnpj: string; nome: string; valorTotal: number; itens: number }>();

    await Promise.all(itensComResultado.map(async (it) => {
      const resultadosUrl = `${PNCP_INTERNO}/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}/itens/${it.numeroItem}/resultados`;
      const resultados = await pncpGet(resultadosUrl);
      const lista: any[] = Array.isArray(resultados) ? resultados : [];
      for (const r of lista) {
        if (r.dataCancelamento) continue; // pula resultados cancelados
        const cnpj = r.niFornecedor?.replace(/\D/g, "");
        if (!cnpj) continue;
        const nome = r.nomeRazaoSocialFornecedor ?? "Fornecedor";
        const valor = r.valorTotalHomologado ?? 0;
        const existente = fornecedoresMap.get(cnpj);
        if (!existente) {
          fornecedoresMap.set(cnpj, { cnpj, nome, valorTotal: valor, itens: 1 });
        } else {
          existente.valorTotal += valor;
          existente.itens++;
        }
      }
    }));

    fornecedoresExtraidos += fornecedoresMap.size;

    const dataPublicacao = parseDate(ata.dataPublicacaoPncp) ?? new Date(dataStr);
    const objetoAta = ata.objetoContratacao ?? "Ata de Registro de Preços";
    const valorTotalAta = ata.valorTotalEstimado ?? ata.valorTotalHomologado ?? 0;
    const orgaoNome = ata.nomeOrgao ?? "Órgão";
    const orgaoCnpj = ata.cnpjOrgao ?? null;

    // 1 INSERT por ata (skipDuplicates) — upsert individual estoura o pool
    // de conexões do serverless (50 atas concorrentes × N fornecedores).
    const rowsToInsert = [...fornecedoresMap.values()].map((f) => ({
      id:                      randomUUID(),
      numeroControlePNCP:      `${numeroControleAta}-${f.cnpj}`,
      dataPublicacao,
      tipoContratoId:          ATA_TIPO_ID,
      tipoContratoNome:        ATA_TIPO_NOME,
      cnpjFornecedor:          f.cnpj,
      nomeFornecedor:          f.nome,
      cnpjOrgao:               orgaoCnpj,
      nomeOrgao:               orgaoNome,
      objeto:                  objetoAta.slice(0, 2000),
      valorGlobal:             f.valorTotal > 0 ? f.valorTotal : valorTotalAta,
      dataVigenciaInicio:      ata.vigenciaInicio ? parseDate(ata.vigenciaInicio) : null,
      dataVigenciaFim:         ata.vigenciaFim ? parseDate(ata.vigenciaFim) : null,
      numeroControlePncpCompra: numeroControleCompra,
      numeroContratoEmpenho:   ata.numeroAtaRegistroPreco ?? null,
      processo:                null,
      urlContrato:             ata.linkSistemaOrigem ?? null,
      ...classifyContrato({ objeto: objetoAta, valorGlobal: f.valorTotal > 0 ? f.valorTotal : valorTotalAta, cnae: null, cnaeDescricao: null }),
    }));
    if (rowsToInsert.length > 0) {
      try {
        const r = await prisma.pncpContratoCache.createMany({
          data: rowsToInsert,
          skipDuplicates: true,
        });
        saved += r.count;
      } catch (e) {
        console.error("[sync-atas] createMany falhou:", e);
      }
    }
  }));

  return {
    saved,
    totalRegistros,
    totalPaginas,
    pagina,
    paginasRestantes: Math.max(0, totalPaginas - pagina),
    fornecedoresExtraidos,
  };
}

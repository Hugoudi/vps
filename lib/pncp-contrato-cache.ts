/**
 * Busca e cacheia contratos do PNCP por CNPJ.
 *
 * Esta função é projetada para rodar em background (fire-and-forget)
 * após o signup do usuário, populando a tabela PncpContratoCache
 * para que a página /welcome possa ler os dados instantaneamente.
 *
 * Fluxo:
 *  1. Busca contratos no PNCP pelo CNPJ (search)
 *  2. Para cada contrato, busca o detail (com retry) e os itens da compra
 *  3. Salva no cache (PncpContratoCache)
 *  4. Chama enrichCnpj para popular CNAE/email/telefone imediatamente
 *     (necessário para extração de keywords e busca de editais no /welcome)
 */

import { prisma } from "@/lib/db";
import { enrichCnpj } from "@/lib/enrich-cnpj";

const PNCP_SEARCH = "https://pncp.gov.br/api/search/";
const PNCP_V1     = "https://pncp.gov.br/api/pncp/v1";

// Retry config — uma única falha de timeout não deve deixar o contrato sem itens
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 500;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchWithRetry(
  url: string,
  options: RequestInit & { timeoutMs?: number; next?: { revalidate?: number } },
  retries = MAX_RETRIES,
): Promise<Response | null> {
  const { timeoutMs = 8_000, ...fetchOpts } = options;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...fetchOpts,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 429) {
        // Rate limited — espera com backoff exponencial
        await sleep(RETRY_DELAY_MS * attempt * 2);
        continue;
      }
      return res;
    } catch (e: any) {
      if (attempt === retries) {
        console.warn(`[pncp-cache] fetch falhou após ${retries} tentativas: ${url} — ${e?.name ?? "erro"}`);
        return null;
      }
      await sleep(RETRY_DELAY_MS * attempt);
    }
  }
  return null;
}

async function searchContratosByCnpj(cnpj: string, pagina: number, tamPagina = 50): Promise<{ items: any[]; total: number }> {
  try {
    const cnpjLimpo = cnpj.replace(/\D/g, "");
    const params = new URLSearchParams({
      q: cnpjLimpo,
      tipos_documento: "contrato",
      ordenacao: "-data",
      pagina: String(pagina),
      tam_pagina: String(tamPagina),
    });
    const res = await fetchWithRetry(`${PNCP_SEARCH}?${params}`, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
      timeoutMs: 12_000,
    });
    if (!res || !res.ok) return { items: [], total: 0 };
    const j = await res.json().catch(() => null);
    if (!j) return { items: [], total: 0 };
    return { items: j.items ?? [], total: j.total ?? j.count ?? 0 };
  } catch { return { items: [], total: 0 }; }
}

function pncpContratoUrl(ctrl: string | null | undefined): string | null {
  if (!ctrl) return null;
  const m = ctrl.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return `https://pncp.gov.br/app/contratos/${m[1]}/${m[3]}/${parseInt(m[2], 10)}`;
}

async function fetchContratoDetail(ctrl: string): Promise<any | null> {
  const m = ctrl.match(/^(\d{14})-(\d+)-(\d+)\/(\d{4})$/);
  if (!m) return null;
  const url = `${PNCP_V1}/orgaos/${m[1]}/contratos/${m[4]}/${parseInt(m[3], 10)}`;
  const res = await fetchWithRetry(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    },
    next: { revalidate: 3600 },
    timeoutMs: 8_000,
  });
  if (!res || !res.ok) return null;
  return await res.json().catch(() => null);
}

async function fetchItensCompra(compraKey: string): Promise<any[] | null> {
  const m = compraKey.match(/^(\d{14})-(\d+)-(\d+)\/(\d{4})$/);
  if (!m) return null;
  const base = `${PNCP_V1}/orgaos/${m[1]}/compras/${m[4]}/${parseInt(m[3], 10)}/itens`;
  const all: any[] = [];
  for (let pagina = 1; pagina <= 5; pagina++) {
    const res = await fetchWithRetry(`${base}?pagina=${pagina}&tamanhoPagina=50`, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
      next: { revalidate: 3600 },
      timeoutMs: 8_000,
    });
    if (!res || !res.ok) break;
    const j = await res.json().catch(() => null);
    const pageItems = Array.isArray(j) ? j : (j?.itens ?? j?.data ?? []);
    if (pageItems.length === 0) break;
    all.push(...pageItems);
    if (pageItems.length < 50) break;
  }
  return all.length > 0 ? all : null;
}

/**
 * Busca contratos do PNCP por CNPJ e salva no cache (PncpContratoCache).
 * Retorna o número de contratos importados.
 *
 * Fluxo:
 *  1. Busca CNAE/email/telefone do CNPJ via enrichCnpj (cnpja/cnpj.ws/receitaws)
 *     — feito PRIMEIRO para que o CNAE já esteja presente no upsert de cada
 *       contrato (uma única escrita por contrato, sem updateMany posterior)
 *     — se enrichCnpj falhar, segue com cnae=null (não bloqueia o fetch)
 *  2. Busca contratos no PNCP (search)
 *  3. Para cada contrato, busca o detail (com retry) e os itens da compra
 *  4. Salva no cache (PncpContratoCache) com CNAE já populado
 *
 * Deve ser chamada em background (fire-and-forget) após signup/login.
 */
export async function fetchAndCacheContratosFromPNCP(cnpj: string): Promise<number> {
  console.log(`[pncp-cache] Buscando contratos para CNPJ ${cnpj}...`);

  // ── Passo 1: Enriquecimento do CNPJ (CNAE, email, telefone) ──────────────
  // Feito primeiro para incluir o CNAE no upsert de cada contrato.
  // Se falhar, segue com valores null — os contratos ainda são salvos.
  let enrich: {
    cnae?: string | null;
    cnaeDescricao?: string | null;
    email?: string | null;
    telefone?: string | null;
    nomeFantasia?: string | null;
    porte?: string | null;
  } = {};
  try {
    console.log(`[pncp-cache] Enriquecendo CNPJ ${cnpj} (CNAE/email/telefone)...`);
    const dados = await enrichCnpj(cnpj);
    if (dados) {
      enrich = dados;
      console.log(`[pncp-cache] ✅ CNAE obtido: ${dados.cnae ?? "—"} — ${dados.cnaeDescricao ?? ""}`);
    } else {
      console.warn(`[pncp-cache] enrichCnpj não retornou dados para ${cnpj} — seguindo sem CNAE`);
    }
  } catch (e: any) {
    console.warn(`[pncp-cache] enrichCnpj falhou para ${cnpj}: ${e?.message} — seguindo sem CNAE`);
  }

  // ── Passo 2: Buscar contratos no PNCP ────────────────────────────────────
  const first = await searchContratosByCnpj(cnpj, 1);
  console.log(`[pncp-cache] Primeira página: ${first.items.length} itens, total: ${first.total}`);
  if (first.items.length === 0) return 0;

  const totalPages = Math.min(Math.ceil(first.total / 50), 10);
  const extraResults: PromiseSettledResult<{ items: any[]; total: number }>[] = [];
  for (let p = 2; p <= totalPages; p += 2) {
    const batch = [searchContratosByCnpj(cnpj, p)];
    if (p + 1 <= totalPages) batch.push(searchContratosByCnpj(cnpj, p + 1));
    extraResults.push(...(await Promise.allSettled(batch)));
    if (p + 2 <= totalPages) await sleep(400);
  }
  const allItems = [
    ...first.items,
    ...extraResults.flatMap(r => r.status === "fulfilled" ? r.value.items : []),
  ];

  // ── Passo 3 & 4: Buscar detail + itens de cada contrato e salvar no cache ─
  let inseridos = 0;
  const BATCH_SIZE = 5;
  for (let i = 0; i < allItems.length; i += BATCH_SIZE) {
    const batch = allItems.slice(i, i + BATCH_SIZE);

    const batchData = await Promise.all(batch.map(async (item) => {
      const numeroControlePNCP = item.numero_controle_pncp;
      if (!numeroControlePNCP) return null;

      const modalidadeNome = item.modalidade_licitacao_nome ?? null;
      const isPregao = modalidadeNome?.toLowerCase().includes("pregão") || modalidadeNome?.toLowerCase().includes("pregao");
      const categoriaObjeto = isPregao ? "ATA" : "CONTRATO";

      const detail = await fetchContratoDetail(numeroControlePNCP);
      const numeroControlePncpCompra = detail?.numeroControlePncpCompra ?? null;
      const nomeFornecedor = detail?.nomeRazaoSocialFornecedor ?? item.nome_razao_social_fornecedor ?? null;
      const numeroContratoEmpenho = detail?.numeroContratoEmpenho ?? null;
      const processo = detail?.processo ?? null;
      const objetoCompleto = detail?.objetoContrato ?? item.description ?? item.title ?? null;

      let itensCompra: any[] | null = null;
      let totalItens = 0;
      if (numeroControlePncpCompra) {
        itensCompra = await fetchItensCompra(numeroControlePncpCompra);
        totalItens = itensCompra?.length ?? 0;
      }

      const dataFields = {
        cnpjFornecedor:          cnpj,
        nomeFornecedor:          nomeFornecedor,
        nomeOrgao:               item.orgao_nome ?? null,
        cnpjOrgao:               item.orgao_cnpj ?? null,
        ufOrgao:                 (item.uf ?? "").toUpperCase() || null,
        municipioOrgao:          item.municipio_nome ?? null,
        tipoContratoId:          item.tipo_contrato_id ? Number(item.tipo_contrato_id) : null,
        tipoContratoNome:        item.tipo_contrato_nome ?? null,
        categoriaObjeto:         categoriaObjeto,
        objeto:                  objetoCompleto,
        valorGlobal:             Number(item.valor_global ?? 0) || null,
        dataPublicacao:          item.data_publicacao_pncp ? new Date(item.data_publicacao_pncp) : new Date(),
        dataVigenciaInicio:      item.data_inicio_vigencia ? new Date(item.data_inicio_vigencia) : null,
        dataVigenciaFim:         item.data_fim_vigencia ? new Date(item.data_fim_vigencia) : null,
        urlContrato:             pncpContratoUrl(numeroControlePNCP),
        numeroControlePncpCompra: numeroControlePncpCompra,
        numeroContratoEmpenho:   numeroContratoEmpenho,
        processo:                processo,
        itensCompra:             itensCompra ?? undefined,
        totalItensCompra:        totalItens || undefined,
        itensFetchedAt:          itensCompra ? new Date() : undefined,
        // ── Campos de enriquecimento (CNAE já presente no upsert) ──────────
        cnaeFornecedor:          enrich.cnae ?? undefined,
        cnaeDescricaoFornecedor: enrich.cnaeDescricao ?? undefined,
        emailFornecedor:         enrich.email ?? undefined,
        telefoneFornecedor:      enrich.telefone ?? undefined,
        nomeFantasiaFornecedor:  enrich.nomeFantasia ?? undefined,
        porteFornecedor:         enrich.porte ?? undefined,
        enrichedAt:              enrich.cnae ? new Date() : undefined,
      };
      const cleanFields = Object.fromEntries(Object.entries(dataFields).filter(([, v]) => v !== undefined));

      return { numeroControlePNCP, cleanFields };
    }));

    for (const bd of batchData) {
      if (!bd) continue;
      try {
        await prisma.pncpContratoCache.upsert({
          where: { numeroControlePNCP: bd.numeroControlePNCP },
          update: bd.cleanFields as any,
          create: {
            numeroControlePNCP: bd.numeroControlePNCP,
            ...bd.cleanFields,
          } as any,
        });
        inseridos++;
      } catch (e) {
        console.error(`[pncp-cache] Erro ao salvar contrato ${bd.numeroControlePNCP}:`, (e as any)?.message);
      }
    }
  }
  console.log(`[pncp-cache] ${inseridos} contratos importados para CNPJ ${cnpj} (CNAE: ${enrich.cnae ?? "—"})`);
  return inseridos;
}

/**
 * Dispara a busca PNCP em background (fire-and-forget).
 * Não bloqueia o fluxo principal nem aguarda conclusão.
 */
export function triggerPncpCacheFetch(cnpj: string): void {
  // Fire-and-forget: a função roda em background
  fetchAndCacheContratosFromPNCP(cnpj).catch((err) => {
    console.error(`[pncp-cache] Erro em background para CNPJ ${cnpj}:`, err?.message);
  });
}

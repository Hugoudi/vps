/**
 * lib/catalog-atas.ts
 *
 * Ingesta ATAS de Registro de Preços (ARP) de TODAS as prefeituras e órgãos
 * do Brasil no catálogo central.
 *
 * Fonte: PNCP /v1/atas — atas publicadas no PNCP (Lei 14.133/2021)
 *
 * DUAS ESTRATÉGIAS:
 * 1. Por CNPJ de fornecedor (niFornecedor) — busca todas as atas de um fornecedor específico
 * 2. Por data (paginação) — busca todas as atas de todos os fornecedores (lento, 535K+)
 *
 * O endpoint /v1/atas NÃO aceita filtro por UF — apenas dataInicial, dataFinal, pagina e niFornecedor.
 * tamanhoPagina máximo = 10.
 */

import { ingestCatalogBatch, type CatalogItem } from "./catalog";
import https from "https";

const PNCP_CONSULTA = "https://pncp.gov.br/api/consulta/v1";

function toYYYYMMDD(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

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

// fetch do Node trava em IPv6 nessa VPS — https nativo com family:4 força IPv4
function pncpGetOnce(url: string): Promise<any> {
  return new Promise((resolve) => {
    const req = https.get(url, { family: 4, timeout: 15_000, headers: { Accept: "application/json" } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); resolve(null); return; }
      let raw = "";
      res.on("data", (c) => { raw += c; });
      res.on("end", () => { try { resolve(JSON.parse(raw)); } catch { resolve(null); } });
    });
    req.on("error", () => resolve(null));
    req.on("timeout", () => { req.destroy(); resolve(null); });
  });
}

async function pncpGet(url: string): Promise<any> {
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const data = await pncpGetOnce(url);
    if (data) return data;
    await new Promise((r) => setTimeout(r, 1_500));
  }
  return null;
}

function mapAtaToCatalogItem(ata: any): CatalogItem {
  const numeroControle = ata.numeroControlePNCPAta || ata.numeroControlePNCP || ata.numeroControleAta || `ATA-${ata.id}`;
  const orgaoCnpj = ata.cnpjOrgao || ata.orgaoEntidade?.cnpj || ata.unidadeOrgao?.cnpj || undefined;
  const vigenciaFim = parseDate(ata.vigenciaFim || ata.dataVigenciaFim || "");
  // PNCP às vezes envia datas corrompidas (ex: "7203-07-27") — descarta datas absurdas
  const vigenciaFimSane = vigenciaFim && vigenciaFim.getFullYear() < 2100 ? vigenciaFim : undefined;

  return {
    externalId: `PNCP-ATA-${numeroControle}`,
    fonte: "PNCP",
    fonteUrl: ata.linkSistemaOrigem || "https://pncp.gov.br",
    tipo: "ATA",
    orgaoNome: ata.nomeOrgao || ata.orgaoEntidade?.razaoSocial || ata.unidadeOrgao?.nomeOrgao || "Órgão não identificado",
    orgaoCnpj,
    numeroEdital: numeroControle,
    numeroProcesso: ata.numeroControlePNCPCompra || undefined,
    numeroContrato: ata.numeroAtaRegistroPreco || ata.numeroAta || undefined,
    objeto: (ata.objetoContratacao || ata.objetoCompra || ata.objetoAta || "Ata de Registro de Preços").trim(),
    modalidade: "Ata de Registro de Preços",
    valorEstimado: ata.valorTotalEstimado ?? ata.valorTotalHomologado ?? undefined,
    dataPublicacao: ata.dataPublicacaoPncp ? parseDate(ata.dataPublicacaoPncp) : undefined,
    dataVigenciaInicio: parseDate(ata.vigenciaInicio || ata.dataVigenciaInicio || ""),
    dataVigenciaFim: vigenciaFimSane,
    urlEdital: ata.linkSistemaOrigem || undefined,
    urlPortal: "https://pncp.gov.br",
    situacao: ata.cancelado ? "CANCELADA" : "ATIVA",
    tags: ["PNCP", "ATA"],
  };
}

/**
 * Busca atas de registro de preços do PNCP por CNPJ de FORNECEDOR.
 * Retorna todas as atas onde o fornecedor participou/ganhou.
 *
 * @param cnpjFornecedor CNPJ do fornecedor (só números)
 * @param diasQuantos quantos dias atrás buscar (default: 365 = 1 ano)
 * @returns estatísticas da ingestão
 */
export async function ingestAtasPorFornecedor(
  cnpjFornecedor: string,
  diasQuantos = 365,
): Promise<{ coletados: number; criados: number; atualizados: number; erros: number }> {
  const cnpj = cnpjFornecedor.replace(/\D/g, "");
  console.log(`[catalog-atas] Buscando atas por fornecedor CNPJ=${cnpj} — últimos ${diasQuantos} dias`);

  const hoje = new Date();
  const inicio = new Date(Date.now() - diasQuantos * 24 * 60 * 60 * 1000);

  const baseUrl = `${PNCP_CONSULTA}/atas?dataInicial=${toYYYYMMDD(inicio)}&dataFinal=${toYYYYMMDD(hoje)}&tamanhoPagina=10&niFornecedor=${cnpj}`;
  const todasAtas: any[] = [];

  for (let pagina = 1; pagina <= 500; pagina++) {
    const url = `${baseUrl}&pagina=${pagina}`;
    const data = await pncpGet(url);
    if (!data?.data) break;
    const items = data.data as any[];
    if (!items.length) break;

    todasAtas.push(...items);
    console.log(`[catalog-atas] Página ${pagina}: ${items.length} atas (total: ${data.totalRegistros})`);

    if (data.totalPaginas && pagina >= data.totalPaginas) break;
    await new Promise((r) => setTimeout(r, 300));
  }

  if (todasAtas.length === 0) {
    console.log(`[catalog-atas] Nenhuma ata encontrada para CNPJ=${cnpj}`);
    return { coletados: 0, criados: 0, atualizados: 0, erros: 0 };
  }

  const catalogItems = todasAtas.map(mapAtaToCatalogItem);
  const result = await ingestCatalogBatch(catalogItems);

  console.log(`[catalog-atas] CNPJ=${cnpj}: ${result.created} novas, ${result.updated} atualizadas`);

  return {
    coletados: catalogItems.length,
    criados: result.created,
    atualizados: result.updated,
    erros: result.errors,
  };
}

/**
 * Busca atas de registro de preços do PNCP por data (paginação).
 * Usado pelo cron para popular o catálogo global.
 *
 * @param diasQuantos quantos dias atrás buscar (default: 30)
 * @param maxPages máximo de páginas (cada página = 10 atas)
 * @param paginaInicial página inicial (para round-robin entre execuções)
 */
export async function ingestAtasPncpToCatalog(
  diasQuantos = 30,
  maxPages = 10,
  paginaInicial = 1,
): Promise<{ coletados: number; criados: number; atualizados: number; erros: number }> {
  console.log(`[catalog-atas] Buscando atas PNCP — últimos ${diasQuantos} dias, páginas ${paginaInicial}-${paginaInicial + maxPages - 1}`);

  const hoje = new Date();
  const inicio = new Date(Date.now() - diasQuantos * 24 * 60 * 60 * 1000);

  const baseUrl = `${PNCP_CONSULTA}/atas?dataInicial=${toYYYYMMDD(inicio)}&dataFinal=${toYYYYMMDD(hoje)}&tamanhoPagina=10`;
  const todasAtas: any[] = [];

  for (let p = 0; p < maxPages; p++) {
    const pagina = paginaInicial + p;
    const url = `${baseUrl}&pagina=${pagina}`;
    const data = await pncpGet(url);
    if (!data?.data) break;
    const items = data.data as any[];
    if (!items.length) break;

    todasAtas.push(...items);
    if (p === 0) console.log(`[catalog-atas] Total disponível: ${data.totalRegistros} atas em ${data.totalPaginas} páginas`);

    if (data.totalPaginas && pagina >= data.totalPaginas) break;
    await new Promise((r) => setTimeout(r, 300));
  }

  if (todasAtas.length === 0) return { coletados: 0, criados: 0, atualizados: 0, erros: 0 };

  const catalogItems = todasAtas.map(mapAtaToCatalogItem);
  const result = await ingestCatalogBatch(catalogItems);

  return { coletados: catalogItems.length, criados: result.created, atualizados: result.updated, erros: result.errors };
}

/**
 * Ingesta atas com paginação rotativa (para o cron).
 */
export async function ingestAtasByUf(
  paginasPorRodada = 20,
  rodadaIndex = 0,
  diasQuantos = 30,
): Promise<{ coletados: number; criados: number; atualizados: number; erros: number; ufsProcessadas: string[] }> {
  const paginaInicial = rodadaIndex * paginasPorRodada + 1;
  const result = await ingestAtasPncpToCatalog(diasQuantos, paginasPorRodada, paginaInicial);
  return { ...result, ufsProcessadas: ["TODAS"] };
}

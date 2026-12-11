/**
 * lib/catalog-empenhos.ts
 *
 * Ingesta EMPENHOS e CONTRATOS de TODAS as prefeituras e órgãos do Brasil
 * no catálogo central.
 *
 * Fonte: PNCP /v1/contratos — contratos e empenhos publicados no PNCP
 *
 * DUAS ESTRATÉGIAS:
 * 1. Por CNPJ de fornecedor (niFornecedor) — busca todos os empenhos/contratos de um fornecedor
 * 2. Por data (paginação) — busca todos os empenhos de todos os fornecedores (lento, 174K+)
 *
 * tipoContrato.id === 7 → empenho
 * outros tipos → contrato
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

function mapContratoToCatalogItem(c: any): CatalogItem {
  const numeroControle = c.numeroControlePNCP || `EMP-${c.id}`;
  const ufSigla = c.unidadeOrgao?.ufSigla || undefined;
  const municipio = c.unidadeOrgao?.municipioNome || undefined;
  const orgaoCnpj = c.orgaoEntidade?.cnpj || undefined;
  const tipoNome = (c.tipoContrato?.nome || "").toLowerCase();
  const isEmpenho = c.tipoContrato?.id === 7 || tipoNome.includes("empenho");
  const fornecedorNome = c.nomeRazaoSocialFornecedor || c.nomeFornecedor || c.razaoSocialFornecedor || undefined;
  const fornecedorCnpj = c.niFornecedor ? c.niFornecedor.replace(/\D/g, "") : undefined;
  const vigenciaFim = parseDate(c.dataVigenciaFim || "");
  const vigenciaFimSane = vigenciaFim && vigenciaFim.getFullYear() < 2100 ? vigenciaFim : undefined;

  return {
    externalId: `PNCP-${isEmpenho ? "EMPENHO" : "CONTRATO"}-${numeroControle}`,
    fonte: "PNCP",
    fonteUrl: "https://pncp.gov.br",
    tipo: isEmpenho ? "EMPENHO" : "CONTRATO",
    orgaoNome: c.orgaoEntidade?.razaoSocial || c.unidadeOrgao?.nomeUnidade || "Órgão não identificado",
    orgaoCnpj,
    uf: ufSigla,
    municipio,
    numeroEdital: c.numeroControlePncpCompra || c.numeroCompra || undefined,
    numeroProcesso: c.processo || undefined,
    numeroContrato: c.numeroContratoEmpenho || c.numeroControlePNCP || undefined,
    objeto: (c.objetoContrato || "Contrato/Empenho").trim(),
    modalidade: c.tipoContrato?.nome || (isEmpenho ? "Empenho" : "Contrato"),
    valorEstimado: c.valorGlobal ?? c.valorInicial ?? c.valorAcumulado ?? undefined,
    dataPublicacao: c.dataPublicacaoPncp ? parseDate(c.dataPublicacaoPncp) : undefined,
    dataVigenciaInicio: c.dataVigenciaInicio ? parseDate(c.dataVigenciaInicio) : undefined,
    dataVigenciaFim: vigenciaFimSane,
    urlPortal: "https://pncp.gov.br",
    situacao: c.situacaoContrato || (isEmpenho ? "EMITIDO" : "VIGENTE"),
    fornecedorNome,
    fornecedorCnpj,
    tags: ["PNCP", isEmpenho ? "EMPENHO" : "CONTRATO", ufSigla].filter(Boolean) as string[],
  };
}

/**
 * Busca contratos/empenhos do PNCP por CNPJ de FORNECEDOR.
 * Retorna todos os empenhos e contratos onde o fornecedor foi contratado.
 *
 * @param cnpjFornecedor CNPJ do fornecedor (só números)
 * @param diasQuantos quantos dias atrás buscar (default: 365 = 1 ano)
 * @returns estatísticas da ingestão
 */
export async function ingestEmpenhosPorFornecedor(
  cnpjFornecedor: string,
  diasQuantos = 365,
): Promise<{ coletados: number; criados: number; atualizados: number; erros: number }> {
  const cnpj = cnpjFornecedor.replace(/\D/g, "");
  console.log(`[catalog-empenhos] Buscando empenhos por fornecedor CNPJ=${cnpj} — últimos ${diasQuantos} dias`);

  const hoje = new Date();
  const inicio = new Date(Date.now() - diasQuantos * 24 * 60 * 60 * 1000);

  const baseUrl = `${PNCP_CONSULTA}/contratos?dataInicial=${toYYYYMMDD(inicio)}&dataFinal=${toYYYYMMDD(hoje)}&tamanhoPagina=10&niFornecedor=${cnpj}`;
  const todosContratos: any[] = [];

  for (let pagina = 1; pagina <= 500; pagina++) {
    const url = `${baseUrl}&pagina=${pagina}`;
    const data = await pncpGet(url);
    if (!data?.data) break;
    const items = data.data as any[];
    if (!items.length) break;

    todosContratos.push(...items);
    console.log(`[catalog-empenhos] Página ${pagina}: ${items.length} contratos (total: ${data.totalRegistros})`);

    if (data.totalPaginas && pagina >= data.totalPaginas) break;
    await new Promise((r) => setTimeout(r, 300));
  }

  if (todosContratos.length === 0) {
    console.log(`[catalog-empenhos] Nenhum contrato encontrado para CNPJ=${cnpj}`);
    return { coletados: 0, criados: 0, atualizados: 0, erros: 0 };
  }

  const catalogItems = todosContratos.map(mapContratoToCatalogItem);
  const result = await ingestCatalogBatch(catalogItems);

  console.log(`[catalog-empenhos] CNPJ=${cnpj}: ${result.created} novos, ${result.updated} atualizados`);

  return {
    coletados: catalogItems.length,
    criados: result.created,
    atualizados: result.updated,
    erros: result.errors,
  };
}

/**
 * Busca contratos/empenhos do PNCP por data (paginação).
 * Usado pelo cron para popular o catálogo global.
 */
export async function ingestEmpenhosPncpToCatalog(
  diasQuantos = 30,
  maxPages = 10,
  paginaInicial = 1,
): Promise<{ coletados: number; criados: number; atualizados: number; erros: number }> {
  console.log(`[catalog-empenhos] Buscando contratos PNCP — últimos ${diasQuantos} dias, páginas ${paginaInicial}-${paginaInicial + maxPages - 1}`);

  const hoje = new Date();
  const inicio = new Date(Date.now() - diasQuantos * 24 * 60 * 60 * 1000);

  const baseUrl = `${PNCP_CONSULTA}/contratos?dataInicial=${toYYYYMMDD(inicio)}&dataFinal=${toYYYYMMDD(hoje)}&tamanhoPagina=10`;
  const todosContratos: any[] = [];

  for (let p = 0; p < maxPages; p++) {
    const pagina = paginaInicial + p;
    const url = `${baseUrl}&pagina=${pagina}`;
    const data = await pncpGet(url);
    if (!data?.data) break;
    const items = data.data as any[];
    if (!items.length) break;

    todosContratos.push(...items);
    if (p === 0) console.log(`[catalog-empenhos] Total disponível: ${data.totalRegistros} contratos em ${data.totalPaginas} páginas`);

    if (data.totalPaginas && pagina >= data.totalPaginas) break;
    await new Promise((r) => setTimeout(r, 300));
  }

  if (todosContratos.length === 0) return { coletados: 0, criados: 0, atualizados: 0, erros: 0 };

  const catalogItems = todosContratos.map(mapContratoToCatalogItem);
  const result = await ingestCatalogBatch(catalogItems);

  return { coletados: catalogItems.length, criados: result.created, atualizados: result.updated, erros: result.errors };
}

/**
 * Ingesta empenhos/contratos com paginação rotativa (para o cron).
 */
export async function ingestEmpenhosByUf(
  paginasPorRodada = 20,
  rodadaIndex = 0,
  diasQuantos = 30,
): Promise<{ coletados: number; criados: number; atualizados: number; erros: number; ufsProcessadas: string[] }> {
  const paginaInicial = rodadaIndex * paginasPorRodada + 1;
  const result = await ingestEmpenhosPncpToCatalog(diasQuantos, paginasPorRodada, paginaInicial);
  return { ...result, ufsProcessadas: ["TODAS"] };
}

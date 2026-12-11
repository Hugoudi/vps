/**
 * lib/pncp.ts
 *
 * Cliente para a API pública do PNCP (Portal Nacional de Contratações Públicas).
 * Zero autenticação, zero custo.
 *
 * Documentação oficial: https://pncp.gov.br/api/pncp/swagger-ui/index.html
 */

import { canonicalCidade, normalizeCidadeNome } from "./cidades";

const PNCP_TIMEOUT_MS = Number(process.env.PNCP_TIMEOUT_MS) || 45000

// ─── Tipos ────────────────────────────────────────────────────────────────────

export interface PncpContratacao {
  sequencialCompra: number
  anoCompra: number
  numeroControlePNCP?: string       // número de controle único
  orgaoEntidade: {
    cnpj: string
    razaoSocial: string
    ufSigla?: string
  }
  unidadeOrgao?: {
    ufSigla?: string
    municipioNome?: string
  }
  objetoCompra: string              // Objeto/descrição da compra
  palavrasChave?: string            // Palavras-chave cadastradas pelo órgão (separadas por ;)
  catmat?: string                   // Código(s) CATMAT — materiais (ex: "273698; 282651")
  catserv?: string                  // Código(s) CATSERV — serviços (ex: "17663")
  valorTotalEstimado?: number
  dataPublicacaoPncp: string        // ISO date string
  dataEncerramentoProposta?: string // prazo final para envio de propostas
  dataAberturaPropostas?: string    // data/hora de abertura das propostas
  linkSistemaOrigem?: string        // URL no portal de origem
  modalidadeNome?: string
  modalidadeId?: number
}

/**
 * Converte datas retornadas pelo PNCP para Date de forma tolerante.
 * Aceita ISO, yyyy-MM-dd e yyyyMMdd.
 * Em data sem horário, assume fim do dia (23:59:59.999) para não excluir cedo demais.
 */
function parsePncpDate(value?: string): Date | null {
  if (!value) return null
  const raw = String(value).trim()
  if (!raw) return null

  // yyyyMMdd
  if (/^\d{8}$/.test(raw)) {
    const y = Number(raw.slice(0, 4))
    const m = Number(raw.slice(4, 6)) - 1
    const d = Number(raw.slice(6, 8))
    const dt = new Date(y, m, d, 23, 59, 59, 999)
    return Number.isNaN(dt.getTime()) ? null : dt
  }

  // yyyy-MM-dd
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split("-").map(Number)
    const dt = new Date(y, m - 1, d, 23, 59, 59, 999)
    return Number.isNaN(dt.getTime()) ? null : dt
  }

  // ISO e variantes
  const parsed = new Date(raw)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

/**
 * Mantém apenas contratações com prazo aberto nos próximos N dias.
 * Descarta as que já encerraram ou que encerram após N dias.
 */
export function filterOpenProposals(
  contratacoes: PncpContratacao[],
  reference = new Date(),
  diasFuturos = 30,
): PncpContratacao[] {
  const maxDate = new Date(reference)
  maxDate.setDate(maxDate.getDate() + diasFuturos)

  return contratacoes.filter((c) => {
    if (!c.dataEncerramentoProposta) return false
    const deadline = parsePncpDate(c.dataEncerramentoProposta)
    if (!deadline) return false
    // Prazo entre hoje e +N dias
    return deadline >= reference && deadline <= maxDate
  })
}

export interface PncpArquivo {
  url: string
  titulo: string
  tipodocumentocodigo?: number
}

export type MatchField = "objetoCompra" | "palavrasChave" | "catmat" | "catserv"

export interface PncpMatch {
  contratacao: PncpContratacao
  keyword: string
  matchedField: MatchField | null       // qual campo gerou o match (null = sem filtro)
  pncpId: string                        // unique: cnpj-ano-seq
  uf: string | null
  cidade: string | null                 // município da unidade compradora
  urlArquivo: string | null             // URL do primeiro arquivo (edital)
  pncpUrl: string                       // link para visualização
  dataEncerramentoProposta: Date | null // prazo de envio de propostas
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

// Base URL real do PNCP API v1
// Endpoints principais:
// 1) Busca: GET /v1/contratacoes/publicacao (params: dataInicial, dataFinal, codigoModalidadeContratacao, pagina)
// 2) Detalhes: GET /v1/orgaos/{cnpj}/compras/{ano}/{sequencial}
// 3) Arquivos: GET /v1/orgaos/{cnpj}/compras/{ano}/{sequencial}/arquivos/{id}
// Nota: servidor moveu de /pncp-api/v1 para /api/consulta/v1
const BASE_URL = "https://pncp.gov.br/api/consulta/v1"

// ─── Cache em memória para fetchPncpOpenProposals ───────────────────────────
// Evita re-buscar o PNCP quando o usuário recarrega o welcome ou tenta novamente
// após um timeout do frontend. TTL curto (5 min) para não servir dados stale.
interface OpenProposalsCacheEntry {
  data: PncpContratacao[];
  expiresAt: number;
}
const openProposalsCache = new Map<string, OpenProposalsCacheEntry>();
const OPEN_PROPOSALS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos

function openProposalsCacheKey(uf: string | undefined, maxPages: number, diasFuturos: number, paginaInicio: number): string {
  return `${uf ?? "TODAS"}|${maxPages}|${diasFuturos}|${paginaInicio}`;
}

/** Formata data como YYYYMMDD para os parâmetros do PNCP. */
function toYYYYMMDD(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}${month}${day}`
}

/** ID único para uma contratação no PNCP. */
export function buildPncpId(cnpj: string, ano: number, seq: number): string {
  return `${cnpj}-${ano}-${seq}`
}

/**
 * Monta a URL para visualizar a contratação no portal PNCP.
 * Ex: https://pncp.gov.br/app/editais/{cnpj}/{ano}/{seq}
 */
export function buildPncpUrl(cnpj: string, ano: number, seq: number): string {
  return `https://pncp.gov.br/app/editais/${cnpj}/${ano}/${String(seq).padStart(8, "0")}`
}

// ─── Scraper Worker Integration (DESATIVADO - API pública funciona sem ele) ────

/**
 * @deprecated A API do PNCP é pública e funciona perfeitamente com fetch nativo.
 * Mantido apenas para compatibilidade - sempre retorna null para usar fetch direto.
 */
async function fetchPncpViaPlaywright(_url: string): Promise<any | null> {
  // A API do PNCP é pública e não requer scraper-worker
  return null
}

// ─── API Calls ────────────────────────────────────────────────────────────────

/**
 * Busca contratações publicadas em um intervalo de datas.
 * Endpoint: GET /v1/contratacoes/publicacao
 * Parâmetros obrigatórios: dataInicial, dataFinal, codigoModalidadeContratacao, pagina
 *
 * Suporta dois modos de paginação:
 * - normal: páginas 1..maxPages  sequencialmente (bom para monitoring recente)
 * - stride: distribui maxPages requisições uniformemente por todo o dataset (bom para busca textual),
 *   buscando a página 1 primeiro para descobrir totalPaginas.
 *
 * Usa tamanhoPagina=50 (testado e aceito pela API), dando 5× mais dados por request do que o padrão.
 */
export async function fetchPncpDelta(
  dateFrom: Date,
  dateTo: Date,
  maxPages = 10,
  codigoModalidade?: number, // Se não informado, busca todas as modalidades
  uf?: string,
  strideSample = false, // quando true, distribui páginas pelo dataset inteiro
  paginaInicio = 1, // página inicial para paginação manual
  q?: string, // filtro de texto server-side (?q=) — suportado pelo endpoint publicacao
): Promise<PncpContratacao[]> {
  const inicio = toYYYYMMDD(dateFrom)
  const fim    = toYYYYMMDD(dateTo)

  // tamanhoPagina=50 é o máximo aceito pela API pública do PNCP (100 retorna undefined)
  const PAGE_SIZE = 50

  // Todas as modalidades de contratação do PNCP (1-9):
  //   1 = Pregão Eletrônico        ✅ edital
  //   2 = Concorrência              ✅ edital
  //   3 = Concorrência Eletrônica   ✅ edital
  //   4 = Dispensa de Licitação     ✅ usuário quer
  //   5 = Inexigibilidade           ✅ usuário quer
  //   6 = Tomada de Preços          ✅ edital
  //   7 = Pregão Presencial         ✅ edital
  //   8 = Leilão                    ✅ edital
  //   9 = Adesão a Ata              ✅ usuário quer
  const modalidades = codigoModalidade ? [codigoModalidade] : [1, 2, 3, 4, 5, 6, 7, 8, 9]

  /** Busca uma página individual com retry (3 tentativas). Retorna [] em erro.
   *  Tenta scraper-worker (Playwright) primeiro para contornar WAF, fallback para fetch nativo.
   *  Inclui retry com backoff para HTTP 429 (rate limit) e timeout aumentado (30s).
   */
  const fetchPage = async (baseUrl: string, modalidade: number, pagina: number): Promise<PncpContratacao[]> => {
    const url = `${baseUrl}&pagina=${pagina}`

    // Tentativa 1: Usar scraper-worker (Chrome real) para contornar WAF/JA3
    const playwrightData = await fetchPncpViaPlaywright(url)
    if (playwrightData !== null) {
      // Sucesso via scraper-worker
      return Array.isArray(playwrightData) ? playwrightData : (playwrightData?.data ?? [])
    }

    // Fallback: Tentativas com fetch nativo (pode ser bloqueado pelo WAF)
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetch(url, {
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: AbortSignal.timeout(30000),
        })
        if (res.status === 204 || res.status === 404) return []
        // Rate limit: aguarda com backoff exponencial antes de tentar novamente
        if (res.status === 429) {
          const wait = 2000 * attempt
          console.warn(`[pncp] HTTP 429 modalidade ${modalidade} página ${pagina} — aguardando ${wait}ms (tentativa ${attempt}/3)`)
          await new Promise<void>((r) => setTimeout(r, wait))
          continue
        }
        if (!res.ok) {
          console.error(`[pncp] HTTP ${res.status} modalidade ${modalidade} página ${pagina}`)
          return []
        }
        const data = await res.json().catch(() => null)
        if (!data) return []
        return Array.isArray(data) ? data : (data?.data ?? [])
      } catch (err) {
        const e = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
        console.warn(`[pncp] timeout/erro modalidade ${modalidade} página ${pagina} tentativa ${attempt}: ${e}`)
        if (attempt < 3) await new Promise<void>((r) => setTimeout(r, 1000 * attempt))
      }
    }
    return []
  }

  /** Busca todas as páginas de uma modalidade em paralelo. */
  const fetchModalidade = async (modalidade: number): Promise<PncpContratacao[]> => {
    const ufParam = uf ? `&uf=${encodeURIComponent(uf)}` : ""
    const qParam  = q  ? `&q=${encodeURIComponent(q)}`   : ""
    const baseUrl = `${BASE_URL}/contratacoes/publicacao?dataInicial=${inicio}&dataFinal=${fim}&codigoModalidadeContratacao=${modalidade}${ufParam}${qParam}&tamanhoPagina=${PAGE_SIZE}`

    if (strideSample) {
      // Descobre o total de páginas com a página 1, depois distribui as restantes uniformemente
      let totalPaginas = 1
      let firstList: PncpContratacao[] = []
      try {
        const firstRes = await fetch(`${baseUrl}&pagina=1`, {
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: AbortSignal.timeout(30000),
        })
        if (!firstRes.ok) return []
        const firstData = await firstRes.json().catch(() => null)
        if (!firstData) return []
        firstList = Array.isArray(firstData) ? firstData : (firstData?.data ?? [])
        if (firstList.length === 0) return []
        totalPaginas = firstData?.totalPaginas ?? 1
      } catch {
        return []
      }

      if (totalPaginas <= 1 || maxPages <= 1) return firstList

      // Stride: distribui (maxPages - 1) páginas restantes pelo intervalo [2..totalPaginas]
      const remaining = maxPages - 1
      const pagesToFetch = totalPaginas - 1 <= remaining
        ? Array.from({ length: totalPaginas - 1 }, (_, i) => i + 2)
        : (() => {
            const stride = (totalPaginas - 1) / remaining
            return Array.from({ length: remaining }, (_, i) =>
              Math.min(totalPaginas, Math.round(2 + i * stride)),
            )
          })()

      // Busca as páginas de stride em lotes de 2 (evita rate limit 429 do PNCP)
      const strideResults: PncpContratacao[] = []
      for (let i = 0; i < pagesToFetch.length; i += 2) {
        const batch = pagesToFetch.slice(i, i + 2)
        const batchResults = await Promise.allSettled(batch.map((p) => fetchPage(baseUrl, modalidade, p)))
        strideResults.push(...batchResults.flatMap((r) => (r.status === "fulfilled" ? r.value : [])))
        if (i + 2 < pagesToFetch.length) await new Promise<void>((r) => setTimeout(r, 300))
      }
      return [...firstList, ...strideResults]
    } else {
      // Normal: busca páginas sequencialmente (evita rate limit 429 do PNCP)
      const pagesToFetch = Array.from({ length: maxPages }, (_, i) => paginaInicio + i)
      const results: PncpContratacao[] = []
      for (const p of pagesToFetch) {
        const pageData = await fetchPage(baseUrl, modalidade, p)
        results.push(...pageData)
        // Se a página veio vazia, não há mais dados
        if (pageData.length === 0) break
      }
      return results
    }
  }

  // Busca modalidades em lotes de 3 (evita rate limit 429 do PNCP)
  const BATCH_SIZE = 3
  const resultados: PncpContratacao[] = []
  for (let i = 0; i < modalidades.length; i += BATCH_SIZE) {
    const batch = modalidades.slice(i, i + BATCH_SIZE)
    const batchResults = await Promise.allSettled(batch.map(fetchModalidade))
    resultados.push(...batchResults.flatMap((r) => (r.status === "fulfilled" ? r.value : [])))
    // Pausa entre lotes para evitar rate limit
    if (i + BATCH_SIZE < modalidades.length) {
      await new Promise<void>((r) => setTimeout(r, 500))
    }
  }

  // Filtro de qualidade: remove contratações com texto de portal/navegação (lixo)
  // O PNCP às vezes indexa portais como "órgãos" e retorna HTML da página como objeto
  const PADROES_LIXO_PORTAL = [
    /cliente.*tipo de arquivo.*status.*data notif/i,
    /navegador n[aã]o est[aá] configurado/i,
    /aceitar.*cookies/i,
    /aceitar.*popups/i,
    /nossas p[aá]ginas/i,
    /links? [úu]teis.*pol[ií]tica de privacidade/i,
    /sobre o e-?compras/i,
    /compacta.*lentid/i,
    /compradores?:.*solu[cç][oõ]es pr[aá]ticas/i,
    /fornecedores?:.*encontre as melhores oportunidades/i,
    /sociedade:.*todas as informa[cç][oõ]es/i,
    /o pl \d/i,
    /o artigo analisa/i,
    /quer vender para o governo/i,
  ]
  const antes = resultados.length
  const limpos = resultados.filter((c) => {
    const obj = (c.objetoCompra ?? "").trim()
    if (PADROES_LIXO_PORTAL.some((p) => p.test(obj))) return false
    return true
  })
  if (limpos.length < antes) {
    console.log(`[pncp] fetchPncpDelta: filtradas ${antes - limpos.length} contratações com texto de portal (lixo)`)
  }
  return limpos
}

/**
 * Busca os detalhes completos de uma contratação específica.
 * Endpoint: GET /v1/orgaos/{cnpj}/compras/{ano}/{sequencial}
 * Retorna o objeto completo com lista de documentos/arquivos/anexos.
 */
export async function fetchPncpDetalhes(
  cnpj: string,
  ano: number,
  seq: number,
): Promise<any> {
  const url = `${BASE_URL}/orgaos/${cnpj}/compras/${ano}/${seq}`
  
  // Tentativa 1: scraper-worker (Chrome real)
  const playwrightData = await fetchPncpViaPlaywright(url)
  if (playwrightData !== null) return playwrightData
  
  // Fallback: fetch nativo
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store" })
    if (!res.ok) return null
    const data = await res.json().catch(() => null)
    return data
  } catch {
    return null
  }
}

/**
 * Busca contratos de uma compra específica.
 * Endpoint: GET /v1/orgaos/{cnpj}/compras/{ano}/{seq}/contratos
 * Retorna contratos com fornecedor (niFornecedor, nomeRazaoSocialFornecedor, valorGlobal).
 */
export async function fetchContratosDeCompra(
  cnpj: string,
  ano: number,
  seq: number,
): Promise<any[]> {
  const url = `${BASE_URL}/orgaos/${cnpj}/compras/${ano}/${seq}/contratos?pagina=1&tamanhoPagina=50`
  
  // Tentativa 1: scraper-worker (Chrome real)
  const playwrightData = await fetchPncpViaPlaywright(url)
  if (playwrightData !== null) {
    return Array.isArray(playwrightData) ? playwrightData : (playwrightData?.data ?? [])
  }
  
  // Fallback: fetch nativo
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(PNCP_TIMEOUT_MS),
    })
    if (!res.ok) return []
    const data = await res.json().catch(() => null)
    if (!data) return []
    return Array.isArray(data) ? data : (data?.data ?? [])
  } catch {
    return []
  }
}

/**
 * Busca contratos publicados no PNCP (vencedores reais de licitações).
 * Endpoint: GET /v1/contratos?pagina=1&tamanhoPagina=20&dataInicial=...&dataFinal=...&uf=...
 * Retorna contratos com fornecedor, valor e objeto.
 */
export async function fetchPncpContratos(
  dataInicial: Date,
  dataFinal: Date,
  pagina = 1,
  tamanhoPagina = 50,
  uf?: string,
): Promise<any[]> {
  const fmt = (d: Date) => toYYYYMMDD(d)
  let url = `${BASE_URL}/contratos?pagina=${pagina}&tamanhoPagina=${tamanhoPagina}&dataInicial=${fmt(dataInicial)}&dataFinal=${fmt(dataFinal)}`
  if (uf) url += `&uf=${uf}`
  
  // Tentativa 1: scraper-worker (Chrome real)
  const playwrightData = await fetchPncpViaPlaywright(url)
  if (playwrightData !== null) {
    if (Array.isArray(playwrightData)) return playwrightData
    if (Array.isArray(playwrightData?.data)) return playwrightData.data
    if (Array.isArray(playwrightData?.items)) return playwrightData.items
    return []
  }
  
  // Fallback: fetch nativo
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(PNCP_TIMEOUT_MS),
    })
    if (!res.ok) return []
    const json = await res.json().catch(() => null)
    if (!json) return []
    if (Array.isArray(json)) return json
    if (Array.isArray(json?.data)) return json.data
    if (Array.isArray(json?.items)) return json.items
    return []
  } catch {
    return []
  }
}

/**
 * Busca contratos com stride sampling: pega p.1 para descobrir totalPaginas,
 * depois distribui stridePages páginas uniformemente pelo dataset.
 * Com 10 stride pages × 50 registros = até 500 contratos/mês com cobertura total.
 */
export async function fetchPncpContratosStride(
  dataInicial: Date,
  dataFinal: Date,
  stridePages = 10,
  tamanhoPagina = 50,
  uf?: string,
): Promise<any[]> {
  const fmt = (d: Date) => toYYYYMMDD(d)
  let baseUrl = `${BASE_URL}/contratos?tamanhoPagina=${tamanhoPagina}&dataInicial=${fmt(dataInicial)}&dataFinal=${fmt(dataFinal)}`
  if (uf) baseUrl += `&uf=${uf}`

  const fetchPage = async (p: number): Promise<{ data: any[]; totalPaginas: number }> => {
    try {
      const res = await fetch(`${baseUrl}&pagina=${p}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(PNCP_TIMEOUT_MS),
      })
      if (!res.ok) return { data: [], totalPaginas: 1 }
      const json = await res.json().catch(() => null)
      if (!json) return { data: [], totalPaginas: 1 }
      const data = Array.isArray(json) ? json : (json?.data ?? [])
      const totalPaginas = json?.totalPaginas ?? 1
      return { data, totalPaginas }
    } catch {
      return { data: [], totalPaginas: 1 }
    }
  }

  // Página 1 primeiro para descobrir totalPaginas
  const first = await fetchPage(1)
  if (first.data.length === 0) return []
  if (first.totalPaginas <= 1 || stridePages <= 1) return first.data

  // Distribui (stridePages - 1) páginas pelo intervalo [2..totalPaginas]
  const remaining = stridePages - 1
  const total = first.totalPaginas
  const pages = total - 1 <= remaining
    ? Array.from({ length: total - 1 }, (_, i) => i + 2)
    : Array.from({ length: remaining }, (_, i) => Math.min(total, Math.round(2 + i * ((total - 1) / remaining))))

  // Busca em lotes de 10 páginas paralelas para performance balanceada
  const monthData: any[] = [...first.data]
  const BATCH = 10
  for (let i = 0; i < pages.length; i += BATCH) {
    const batch = pages.slice(i, i + BATCH)
    const results = await Promise.allSettled(batch.map(p => fetchPage(p)))
    for (const r of results) {
      if (r.status === 'fulfilled') monthData.push(...r.value.data)
    }
  }
  return monthData
}

/**
 * Busca TODAS as páginas de contratos de um mês.
 * Usado quando precisamos filtrar por UF (o endpoint /contratos ignora uf=).
 * Limita a maxPages (default 30 = 3000 contratos) para evitar timeout.
 * Processa em lotes de batchSize páginas paralelas.
 */
export async function fetchPncpContratosAllPages(
  dataInicial: Date,
  dataFinal: Date,
  maxPages = 30,
  tamanhoPagina = 100,
  batchSize = 10,
): Promise<any[]> {
  const fmt = (d: Date) => toYYYYMMDD(d)
  const baseUrl = `${BASE_URL}/contratos?tamanhoPagina=${tamanhoPagina}&dataInicial=${fmt(dataInicial)}&dataFinal=${fmt(dataFinal)}`

  const fetchPage = async (p: number): Promise<any[]> => {
    try {
      const res = await fetch(`${baseUrl}&pagina=${p}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(PNCP_TIMEOUT_MS),
      })
      if (!res.ok) return []
      const json = await res.json().catch(() => null)
      return Array.isArray(json) ? json : (json?.data ?? [])
    } catch {
      return []
    }
  }

  // Página 1 primeiro para metadados
  const page1Res = await fetch(`${baseUrl}&pagina=1`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(PNCP_TIMEOUT_MS),
  })
  if (!page1Res.ok) return []
  const page1Json = await page1Res.json().catch(() => null)
  if (!page1Json || !Array.isArray(page1Json.data)) return []
  
  const totalPaginas = Math.min(page1Json.totalPaginas ?? 1, maxPages)
  const allData: any[] = [...page1Json.data]

  // Busca páginas restantes em lotes paralelos
  for (let p = 2; p <= totalPaginas; p += batchSize) {
    const batch = Array.from({ length: Math.min(batchSize, totalPaginas - p + 1) }, (_, i) => p + i)
    const settled = await Promise.allSettled(batch.map(page => fetchPage(page)))
    for (const r of settled) {
      if (r.status === 'fulfilled') allData.push(...r.value)
    }
  }
  return allData
}

/**
 * Busca os itens de uma contratação específica com resultados/vencedores.
 * Endpoint: GET /v1/orgaos/{cnpj}/compras/{ano}/{sequencial}/itens
 * Retorna lista de itens com dados do fornecedor vencedor quando disponível.
 */
export async function fetchPncpItensComResultado(
  cnpj: string,
  ano: number,
  seq: number,
): Promise<any[]> {
  const url = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/compras/${ano}/${seq}/itens`
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store" })
    if (!res.ok) return []
    const data = await res.json().catch(() => null)
    // A API pode retornar um objeto com propriedade 'data' ou um array direto
    if (Array.isArray(data)) return data
    if (data && Array.isArray(data.data)) return data.data
    return []
  } catch {
    return []
  }
}

/**
 * Busca os arquivos (editais, anexos) de uma contratação específica.
 * A API do PNCP funciona em camadas:
 * 1) GET /orgaos/{cnpj}/compras/{ano}/{sequencial} - retorna detalhes com lista de IDs de arquivos
 * 2) GET /orgaos/{cnpj}/compras/{ano}/{sequencial}/arquivos/{id} - retorna o arquivo binário
 * 
 * Esta função retorna as URLs para download dos arquivos.
 */
export async function fetchPncpArquivos(
  cnpj: string,
  ano: number,
  seq: number,
): Promise<PncpArquivo[]> {
  // Busca detalhes completos que contém a lista de arquivos
  const detalhes = await fetchPncpDetalhes(cnpj, ano, seq)
  if (!detalhes) return []
  
  // Extrai lista de arquivos de diferentes possíveis propriedades
  const listaArquivos = detalhes.documentos || detalhes.arquivos || detalhes.anexos || detalhes.itensDocumento || []
  
  if (!Array.isArray(listaArquivos) || listaArquivos.length === 0) {
    return []
  }
  
  // Converte para formato PncpArquivo com URLs corretas
  const arquivos: PncpArquivo[] = []
  
  for (const item of listaArquivos) {
    // Se já tem URL, usa direto
    if (item.url || item.link) {
      arquivos.push({
        url: item.url || item.link,
        titulo: item.titulo || item.nome || item.nomeArquivo || 'Documento',
        tipodocumentocodigo: item.tipoDocumentoCodigo || item.tipodocumentocodigo,
      })
      continue
    }
    
    // Se tem ID, constrói URL do endpoint
    const id = item.id || item.sequencial || item.numeroSequencial
    if (id) {
      arquivos.push({
        url: `${BASE_URL}/orgaos/${cnpj}/compras/${ano}/${seq}/arquivos/${id}`,
        titulo: item.titulo || item.nome || item.nomeArquivo || `Documento ${id}`,
        tipodocumentocodigo: item.tipoDocumentoCodigo || item.tipodocumentocodigo,
      })
    }
  }
  
  return arquivos
}

/**
 * Fallback HTML: busca documentos na página HTML do PNCP quando a API não retorna.
 * URL: https://pncp.gov.br/app/contratacoes/{numeroControlePNCP}
 * Procura links diretos para PDF, DOC, DOCX, ZIP, etc.
 */
export async function fetchPncpArquivosHTML(
  numeroControlePNCP: string,
): Promise<PncpArquivo[]> {
  const url = `https://pncp.gov.br/app/contratacoes/${numeroControlePNCP}`
  try {
    const res = await fetch(url, { 
      headers: { 
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        Accept: "text/html",
      }, 
      cache: "no-store" 
    })
    if (!res.ok) return []
    
    const html = await res.text()
    
    // Regex para encontrar links de documentos
    // Busca por URLs que terminem em .pdf, .doc, .docx, .zip, .xls, .xlsx, .odt
    const linkRegex = /href=["']([^"']*\.(pdf|doc|docx|zip|xls|xlsx|odt|rar|7z)[^"']*)["']/gi
    const matches = [...html.matchAll(linkRegex)]
    
    const arquivos: PncpArquivo[] = []
    const urlsVistas = new Set<string>()
    
    for (const match of matches) {
      let linkUrl = match[1]
      
      // Se for URL relativa, completa com base do PNCP
      if (linkUrl.startsWith('/')) {
        linkUrl = `https://pncp.gov.br${linkUrl}`
      } else if (!linkUrl.startsWith('http')) {
        linkUrl = `https://pncp.gov.br/${linkUrl}`
      }
      
      // Evita duplicatas
      if (urlsVistas.has(linkUrl)) continue
      urlsVistas.add(linkUrl)
      
      // Extrai nome do arquivo da URL
      const fileName = linkUrl.split('/').pop()?.split('?')[0] || 'documento'
      
      arquivos.push({
        url: linkUrl,
        titulo: fileName,
      })
    }
    
    return arquivos
  } catch (err) {
    console.error('[pncp] Erro ao buscar HTML:', err)
    return []
  }
}

/**
 * Busca contratações com recebimento de propostas ainda aberto.
 * Endpoint: GET /v1/contratacoes/proposta
 *
 * Vantagem sobre fetchPncpDelta: não depende de janela de publicação —
 * retorna TODAS as licitações abertas no momento, independente de quando foram publicadas.
 *
 * @param maxPages    máximo de páginas a buscar (50 itens/página)
 * @param uf          filtro opcional de UF
 * @param diasFuturos define o dataFinal como hoje + N dias (padrão 90)
 * @param paginaInicio página inicial para paginação manual (padrão 1)
 */
export async function fetchPncpOpenProposals(
  maxPages = 5,
  uf?: string,
  diasFuturos = 90,
  paginaInicio = 1,
): Promise<PncpContratacao[]> {
  const dataFim  = toYYYYMMDD(new Date(Date.now() + diasFuturos * 24 * 60 * 60 * 1000))
  const ufParam  = uf ? `&uf=${encodeURIComponent(uf)}` : ""
  // Filtra modalidades competitivas + Dispensa
  // 1=Pregão Eletr, 2=Concorrência, 3=Concorrência Eletr, 4=Dispensa, 6=Tomada de Preços, 7=Pregão Presencial, 8=Leilão
  // Exclui: 5=Inexigibilidade, 9=Adesão a Ata
  const MODALIDADES_COMPETITIVAS = [1, 2, 3, 4, 6, 7, 8]
  const baseUrl  = `${BASE_URL}/contratacoes/proposta?dataFinal=${dataFim}${ufParam}&tamanhoPagina=50`

  console.log(`[pncp] fetchPncpOpenProposals: uf=${uf || "TODAS"}, maxPages=${maxPages}, paginaInicio=${paginaInicio}, dataFim=${dataFim}`)

  // ── Cache check ──
  const cacheKey = openProposalsCacheKey(uf, maxPages, diasFuturos, paginaInicio);
  const cached = openProposalsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    console.log(`[pncp] fetchPncpOpenProposals: cache HIT (${cached.data.length} contratações, uf=${uf || "TODAS"})`);
    return cached.data;
  }

  const fetchPage = async (pagina: number): Promise<PncpContratacao[]> => {
    const url = `${baseUrl}&pagina=${pagina}`

    // Sempre usa fetch nativo direto - a API do PNCP é pública
    // Retry com backoff para 429 e timeout reduzido (15s) — PNCP normalmente responde em 2-14s
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        const res = await fetch(url, {
          headers: {
            Accept: "application/json",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          },
          cache: "no-store",
          signal: AbortSignal.timeout(PNCP_TIMEOUT_MS),
        })
        if (res.status === 429) {
          const wait = 2000 * attempt
          console.warn(`[pncp] fetchPncpOpenProposals pág ${pagina} HTTP 429 — aguardando ${wait}ms (tentativa ${attempt}/4)`)
          await new Promise<void>((r) => setTimeout(r, wait))
          continue
        }
        if (res.status >= 500) {
          const wait = 1000 * attempt
          console.warn(`[pncp] fetchPncpOpenProposals pág ${pagina} HTTP ${res.status} — aguardando ${wait}ms (tentativa ${attempt}/4)`)
          await new Promise<void>((r) => setTimeout(r, wait))
          continue
        }
        if (!res.ok) return []
        const data = await res.json().catch(() => null)
        return data?.data ?? []
      } catch (err) {
        const e = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
        console.warn(`[pncp] fetchPncpOpenProposals pág ${pagina} erro tentativa ${attempt}/3: ${e}`)
        if (attempt < 3) await new Promise<void>((r) => setTimeout(r, 1000 * attempt))
      }
    }
    return []
  }

  // Busca página 1 para descobrir totalPaginas
  // NOTA: A API do PNCP retorna dados ordenados do MAIS ANTIGO para o MAIS NOVO
  // Portanto, os dados mais recentes estão nas ÚLTIMAS páginas
  // Timeout reduzido (12s) e 2 tentativas — PNCP normalmente responde em 2-14s
  const firstUrl = `${baseUrl}&pagina=1`
  let firstData_raw: any = null
  for (let attempt = 1; attempt <= 2 && !firstData_raw; attempt++) {
    try {
      const res = await fetch(firstUrl, {
        headers: {
          Accept: "application/json",
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(PNCP_TIMEOUT_MS),
      })
      if (res.ok) firstData_raw = await res.json().catch(() => null)
      if (!res.ok && res.status !== 429 && attempt < 2) {
        await new Promise<void>((r) => setTimeout(r, 1000 * attempt))
      }
    } catch (err) {
      const e = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
      console.warn(`[pncp] fetchPncpOpenProposals pág 1 erro (tentativa ${attempt}/2): ${e}`)
      if (attempt < 2) await new Promise<void>((r) => setTimeout(r, 1000 * attempt))
    }
  }

  if (!firstData_raw) {
    // Fallback: se a página 1 falhou (rate limit/timeout/500), tenta buscar
    // páginas diretamente sem saber o totalPaginas.
    console.warn(`[pncp] fetchPncpOpenProposals: página 1 falhou — tentando páginas diretamente (uf=${uf || "TODAS"})`)

    // Estratégia: tenta páginas de trás para frente (mais recentes primeiro).
    // Tenta páginas altas (nacional ~600) e também páginas baixas (UF pequena ~7).
    const fallbackPages: PncpContratacao[] = []
    const tentativas = [600, 550, 500, 400, 300, 200, 100, 50, 20, 10, 7, 6, 5, 4, 3, 2, 1]

    let primeiraComDados = 0
    for (const p of tentativas) {
      const data = await fetchPage(p)
      if (data.length > 0) {
        primeiraComDados = p
        fallbackPages.push(...data)
        break
      }
    }

    if (primeiraComDados > 0) {
      // Achou dados — busca as páginas posteriores (mais recentes)
      for (let pp = primeiraComDados + 1; pp <= primeiraComDados + maxPages; pp++) {
        const d2 = await fetchPage(pp)
        if (d2.length === 0) break
        fallbackPages.push(...d2)
      }
      // E também a página anterior (mais antiga) para garantir cobertura
      if (primeiraComDados > 1) {
        const dPrev = await fetchPage(primeiraComDados - 1)
        if (dPrev.length > 0) fallbackPages.push(...dPrev)
      }
    }

    if (fallbackPages.length === 0) {
      console.warn(`[pncp] fetchPncpOpenProposals: nenhuma página retornou dados (uf=${uf || "TODAS"})`)
      return []
    }

    // Deduplica por pncpId
    const seen = new Set<string>()
    const unique = fallbackPages.filter(c => {
      const id = `${c.orgaoEntidade?.cnpj}-${c.anoCompra}-${c.sequencialCompra}`
      if (seen.has(id)) return false
      seen.add(id)
      return true
    })

    unique.sort((a, b) => {
      const da = a.dataPublicacaoPncp ? new Date(a.dataPublicacaoPncp).getTime() : 0
      const db = b.dataPublicacaoPncp ? new Date(b.dataPublicacaoPncp).getTime() : 0
      return db - da
    })
    console.log(`[pncp] fetchPncpOpenProposals: fallback retornou ${unique.length} contratações (uf=${uf || "TODAS"})`)
    openProposalsCache.set(cacheKey, { data: unique, expiresAt: Date.now() + OPEN_PROPOSALS_CACHE_TTL_MS });
    return unique
  }

  const totalPaginas: number = firstData_raw?.totalPaginas ?? 1
  console.log(`[pncp] fetchPncpOpenProposals: totalPaginas=${totalPaginas}, buscando ${maxPages} páginas a partir do final (uf=${uf || "TODAS"})`)

  // Calcula as páginas a buscar: a partir do FINAL (mais recentes) para trás
  // A API retorna ordenado do mais antigo (pág 1) para o mais novo (pág totalPaginas)
  const ultimaPagina = totalPaginas
  const primeiraPaginaBuscar = Math.max(1, ultimaPagina - maxPages + 1)
  const pagesToFetch = Array.from(
    { length: ultimaPagina - primeiraPaginaBuscar + 1 },
    (_, i) => primeiraPaginaBuscar + i
  )

  console.log(`[pncp] fetchPncpOpenProposals: buscando páginas ${primeiraPaginaBuscar} até ${ultimaPagina}`)

  // Busca páginas em lotes de 5 (evita rate limit 429 do PNCP)
  const PAGE_BATCH = 5
  const all: PncpContratacao[] = []
  for (let i = 0; i < pagesToFetch.length; i += PAGE_BATCH) {
    const batch = pagesToFetch.slice(i, i + PAGE_BATCH)
    const batchResults = await Promise.allSettled(batch.map(fetchPage))
    all.push(...batchResults.flatMap((r) => (r.status === "fulfilled" ? r.value : [])))
    // Pausa entre lotes para evitar rate limit
    if (i + PAGE_BATCH < pagesToFetch.length) {
      await new Promise<void>((r) => setTimeout(r, 500))
    }
  }
  // Ordena por data de publicação descendente (mais recentes primeiro)
  all.sort((a, b) => {
    const da = a.dataPublicacaoPncp ? new Date(a.dataPublicacaoPncp).getTime() : 0
    const db = b.dataPublicacaoPncp ? new Date(b.dataPublicacaoPncp).getTime() : 0
    return db - da
  })
  // Filtro de qualidade: remove contratações com texto de portal/navegação (lixo)
  // O PNCP às vezes indexa portais como "órgãos" e retorna HTML da página como objeto
  const PADROES_LIXO_PORTAL = [
    /cliente.*tipo de arquivo.*status.*data notif/i,
    /navegador n[aã]o est[aá] configurado/i,
    /aceitar.*cookies/i,
    /aceitar.*popups/i,
    /nossas p[aá]ginas/i,
    /links? [úu]teis.*pol[ií]tica de privacidade/i,
    /sobre o e-?compras/i,
    /compacta.*lentid/i,
    /compradores?:.*solu[cç][oõ]es pr[aá]ticas/i,
    /fornecedores?:.*encontre as melhores oportunidades/i,
    /sociedade:.*todas as informa[cç][oõ]es/i,
    /o pl \d/i,
    /o artigo analisa/i,
    /quer vender para o governo/i,
  ]
  const filtradas = all.filter((c) => {
    const obj = (c.objetoCompra ?? "").trim()
    // Remove texto de navegação de portal
    if (PADROES_LIXO_PORTAL.some((p) => p.test(obj))) return false
    return true
  })
  const removidas = all.length - filtradas.length
  if (removidas > 0) {
    console.log(`[pncp] fetchPncpOpenProposals: filtradas ${removidas} contratações com texto de portal (lixo)`)
  }
  console.log(`[pncp] fetchPncpOpenProposals: retornando ${filtradas.length} contratações no total (uf=${uf || "TODAS"})`)
  openProposalsCache.set(cacheKey, { data: filtradas, expiresAt: Date.now() + OPEN_PROPOSALS_CACHE_TTL_MS });
  return filtradas
}

// ─── Matching ─────────────────────────────────────────────────────────────────

/**
 * Campos onde a keyword é buscada (em ordem de prioridade):
 *  1. objetoCompra   — descrição principal da contratação
 *  2. palavrasChave  — tags cadastradas pelo órgão (separadas por ";")
 *  3. catmat         — código(s) CATMAT de materiais
 *  4. catserv        — código(s) CATSERV de serviços
 *
 * Matching case-insensitive, normalizado (sem acentos).
 * Retorna qual campo gerou o match em `matchedField` para rastreabilidade.
 */
/**
 * Casa keyword por PALAVRA (não substring). Ver comentário em
 * buildNotifications: `includes` cru fazia "fio" casar "desafio" e "cal"
 * casar "calculadora" — o maior gerador de ruído do radar. O sufixo
 * opcional s/es mantém o plural.
 */
const kwRegexCache = new Map<string, RegExp>()
export function matchesKeywordWord(textoNorm: string, kwNorm: string): boolean {
  if (!textoNorm || !kwNorm) return false
  let re = kwRegexCache.get(kwNorm)
  if (!re) {
    const escaped = kwNorm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    re = new RegExp(`(^|[^a-z0-9])${escaped}(s|es)?([^a-z0-9]|$)`)
    kwRegexCache.set(kwNorm, re)
  }
  return re.test(textoNorm)
}

export function filterByKeywords(
  contratacoes: PncpContratacao[],
  keywords: string[],
): Array<{ contratacao: PncpContratacao; keyword: string; matchedField: MatchField }> {
  const normalize = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")

  const normalizedKws = keywords.map((k) => ({
    original: k,
    normalized: normalize(k),
  }))

  const matches: Array<{ contratacao: PncpContratacao; keyword: string; matchedField: MatchField }> = []

  for (const c of contratacoes) {
    // Monta os campos de busca em ordem de prioridade
    const campos: Array<{ field: MatchField; texto: string }> = [
      { field: "objetoCompra",  texto: normalize(c.objetoCompra  ?? "") },
      { field: "palavrasChave", texto: normalize(c.palavrasChave ?? "") },
      { field: "catmat",        texto: normalize(c.catmat        ?? "") },
      { field: "catserv",       texto: normalize(c.catserv       ?? "") },
    ]

    let matched = false
    for (const { original, normalized } of normalizedKws) {
      if (matched) break
      for (const { field, texto } of campos) {
        if (matchesKeywordWord(texto, normalized)) {
          matches.push({ contratacao: c, keyword: original, matchedField: field })
          matched = true
          break // 1 match por contratação é suficiente
        }
      }
    }
  }

  return matches
}

/** Filtro geográfico por keyword: restringe o match a uma UF e/ou município. */
export interface KeywordGeoFilter {
  keyword: string
  uf?:     string | null
  cidade?: string | null
}

/** Normaliza nome de município para comparação: minúsculas, sem acentos e
 *  sem pontuação ("Ji-Paraná" ≡ "ji parana"). */
const normalizeCidade = normalizeCidadeNome

/**
 * Pipeline completo: dado um array de contratações e um mapa
 * organizationId → keywords[], retorna as notificações a criar.
 *
 * Cada keyword pode carregar filtro de UF e/ou cidade — aplicado por keyword,
 * não pela org (antes a cidade de uma keyword restringia as demais e a UF
 * de cada keyword nunca era checada no matching).
 * Comparação de cidade é normalizada (caixa/acentos/pontuação não quebram).
 *
 * Se keywords estiver vazio, retorna TODAS as contratações (sem filtro).
 * Busca o arquivo (edital) se `fetchFiles` for true.
 */
export async function buildNotifications(
  contratacoes: PncpContratacao[],
  orgKeywords: Map<string, Array<string | KeywordGeoFilter>>,
  opts: { fetchFiles?: boolean } = {},
): Promise<Array<PncpMatch & { organizationId: string }>> {
  const results: Array<PncpMatch & { organizationId: string }> = []

  // Cache de arquivos para não buscar 2x a mesma contratação
  const arquivosCache = new Map<string, string | null>()

  // Nomes de portais que o PNCP indexa como "órgãos" — são lixo, não contratações reais
  const NOMES_PORTAL_LIXO = [
    "bll compras", "bnc", "compras mg", "compras df",
    "bolsa nacional de compras", "e-compras",
    "portal de compras", "licitanet", "licitações-e",
    "bbmnet", "bec-sp", "procergs", "fiorilli",
  ]

  const normalizeKw = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")

  // Casa a keyword por PALAVRA, não por substring (ver matchesKeywordWord).
  // Com `includes` cru, o dicionário de CNAE — que gera termos curtos como
  // "fio", "cal", "gas", "sal", "som" — virava ímã de falso-positivo: "fio"
  // casava "desafio", "cal" casava "calculadora", "gas" casava "gastos".
  // Era a principal fonte de ruído do radar, e o frontend
  // (matchesWordBoundary em app/alerts/page.tsx) já filtrava melhor que o
  // motor que grava no banco.

  for (const [orgId, keywords] of orgKeywords.entries()) {
    // Keyword vazia + uf/cidade = wildcard geográfico ("tudo daquela cidade").
    // Keyword vazia sem filtro algum é descartada (equivaleria a wildcard total).
    const entries = keywords
      .map((k) => (typeof k === "string" ? { keyword: k } : k))
      .filter((e) => e.keyword.trim().length > 0 || e.uf || e.cidade)

    // Sem keywords → todas as contratações (sem filtro), exceto portais-lixo
    const wildcardsOnly = entries.length === 0

    for (const c of contratacoes) {
      // Filtro extra: rejeita se o órgão é um portal conhecido
      const orgaoNome = (c.orgaoEntidade.razaoSocial ?? "").toLowerCase()
      if (NOMES_PORTAL_LIXO.some(np => orgaoNome.includes(np))) continue

      const uf = c.unidadeOrgao?.ufSigla ?? c.orgaoEntidade.ufSigla ?? null
      // Canoniza contra o cadastro IBGE — o PNCP envia o município com
      // grafia inconsistente ("Ji-parana", "Guajara-mirim") e o filtro
      // por cidade usa o nome oficial.
      const cidade = await canonicalCidade(uf, c.unidadeOrgao?.municipioNome ?? null)
      const cidadeNorm = cidade ? normalizeCidade(cidade) : null

      const campos: Array<{ field: MatchField; texto: string }> = [
        { field: "objetoCompra",  texto: normalizeKw(c.objetoCompra  ?? "") },
        { field: "palavrasChave", texto: normalizeKw(c.palavrasChave ?? "") },
        { field: "catmat",        texto: normalizeKw(c.catmat        ?? "") },
        { field: "catserv",       texto: normalizeKw(c.catserv       ?? "") },
      ]

      let keyword: string | null = null
      let matchedField: MatchField | null = null

      if (wildcardsOnly) {
        keyword = ""
      } else {
        for (const e of entries) {
          // Filtro geográfico da keyword (por keyword, não por org)
          if (e.uf && (uf ?? "").toUpperCase() !== e.uf.toUpperCase()) continue
          if (e.cidade && (!cidadeNorm || cidadeNorm !== normalizeCidade(e.cidade))) continue

          const kwNorm = normalizeKw(e.keyword)
          // keyword vazia → casa qualquer contratação dentro do filtro geo
          const hit = kwNorm === ""
            ? { field: null as MatchField | null }
            : campos.find(({ texto }) => matchesKeywordWord(texto, kwNorm))
          if (hit) {
            keyword      = e.keyword
            matchedField = hit.field
            break // 1 match por contratação é suficiente
          }
        }
      }

      if (keyword === null) continue

      const cnpj = c.orgaoEntidade.cnpj
      const ano  = c.anoCompra
      const seq  = c.sequencialCompra
      const id   = buildPncpId(cnpj, ano, seq)

      // Arquivos (edital)
      let urlArquivo: string | null = null
      if (opts.fetchFiles) {
        if (arquivosCache.has(id)) {
          urlArquivo = arquivosCache.get(id) ?? null
        } else {
          // 1) Tenta buscar via API de detalhes
          let arquivos = await fetchPncpArquivos(cnpj, ano, seq)
          
          // 2) Fallback HTML se API não retornar documentos
          if (arquivos.length === 0 && c.numeroControlePNCP) {
            arquivos = await fetchPncpArquivosHTML(c.numeroControlePNCP)
          }
          
          // Prefere o primeiro arquivo (geralmente o edital)
          urlArquivo = arquivos[0]?.url ?? null
          arquivosCache.set(id, urlArquivo)
        }
      }

      results.push({
        organizationId: orgId,
        contratacao: c,
        keyword,
        matchedField,
        pncpId: id,
        uf,
        cidade,
        urlArquivo,
        pncpUrl: buildPncpUrl(cnpj, ano, seq),
        dataEncerramentoProposta: parsePncpDate(c.dataEncerramentoProposta),
      })
    }
  }

  return results
}

// ─── PCA (Plano de Contratações Anuais) ──────────────────────────────────────

const PCA_API = "https://pncp.gov.br/api/pncp/v1"

export interface PcaUnit {
  cnpj: string
  anoPca: number
  sequencialPca: number
  razaoSocial: string
  codigoUnidade: string
  nomeUnidade: string
  quantidade: number           // número de itens nesta unidade
  dataPublicacaoPncp: string
}

export interface PcaItem {
  cnpj: string
  anoPca: number
  sequencialPca: number
  numeroItem: number
  descricao: string
  valorTotal: number
  categoriaItemPcaNome?: string  // "Material" ou "Serviço"
  dataDesejada?: string          // yyyy-MM-dd
  // Campos extras do endpoint global
  orgaoCnpj?: string
  orgaoNome?: string
  quantidadeEstimada?: number
  unidadeMedida?: string
  pdmCodigo?: string
  pdmDescricao?: string
  naturezaDespesaNome?: string
  informacaoComplementar?: string
}

/**
 * Busca itens do PCA globalmente via endpoint de consulta.
 * Endpoint: GET /api/consulta/v1/pca/ (sem CNPJ — todos os órgãos)
 * Suporta filtro por anoPca, uf (opcional).
 */
export async function fetchPcaGlobal(
  ano: number,
  pagina: number,
  uf?: string,
): Promise<{ items: PcaItem[]; totalPaginas: number }> {
  let url = `${BASE_URL}/pca?anoPca=${ano}&pagina=${pagina}&tamanhoPagina=50`
  if (uf) url += `&uf=${encodeURIComponent(uf)}`

  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(PNCP_TIMEOUT_MS),
    })
    if (!res.ok) return { items: [], totalPaginas: 0 }
    const json = await res.json().catch(() => null)
    if (!json) return { items: [], totalPaginas: 0 }

    const raw: Record<string, unknown>[] = json?.data ?? json?.value ?? []
    const totalPaginas: number = json?.totalPaginas ?? 1

    const items: PcaItem[] = raw.map((i) => {
      const cnpj = (i.cnpjOrgao ?? i.orgaoCnpj ?? i.cnpj ?? "") as string
      const descricao = ((i.descricao ?? i.pdmDescricao ?? i.classificacaoSuperiorNome ?? "Item sem descrição") as string).trim()
      return {
        cnpj,
        anoPca: ano,
        sequencialPca: (i.sequencialPca ?? i.sequencial ?? 0) as number,
        numeroItem: (i.numeroItem ?? i.numero ?? 0) as number,
        descricao,
        valorTotal: (i.valorTotal ?? 0) as number,
        categoriaItemPcaNome: i.categoriaItemPcaNome as string | undefined,
        dataDesejada: i.dataDesejada as string | undefined,
        orgaoCnpj: cnpj,
        orgaoNome: (i.razaoSocialOrgao ?? i.orgaoNome ?? i.nomeOrgao ?? "") as string,
        quantidadeEstimada: i.quantidadeEstimada as number | undefined,
        unidadeMedida: i.unidadeMedida as string | undefined,
        pdmCodigo: (i.pdmCodigo ?? "") as string,
        pdmDescricao: (i.pdmDescricao ?? "") as string,
        naturezaDespesaNome: i.naturezaDespesaNome as string | undefined,
        informacaoComplementar: i.informacaoComplementar as string | undefined,
      }
    })

    return { items, totalPaginas }
  } catch {
    return { items: [], totalPaginas: 0 }
  }
}

/**
 * Retorna as unidades (planos) de um órgão para o ano informado.
 * Endpoint: GET /v1/orgaos/{cnpj}/pca/{ano}/consolidado/unidades
 */
export async function fetchPcaUnits(
  cnpj: string,
  ano: number,
  maxPages = 3,
): Promise<PcaUnit[]> {
  const units: PcaUnit[] = []
  const PAGE_SIZE = 50

  for (let pagina = 1; pagina <= maxPages; pagina++) {
    try {
      const res = await fetch(
        `${PCA_API}/orgaos/${cnpj}/pca/${ano}/consolidado/unidades?pagina=${pagina}&tamanhoPagina=${PAGE_SIZE}`,
        { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(PNCP_TIMEOUT_MS) },
      )
      if (!res.ok) break
      const json = await res.json().catch(() => null)
      if (!json) break
      const list: PcaUnit[] = json?.value ?? json ?? []
      if (!Array.isArray(list) || list.length === 0) break
      units.push(...list)
      if (list.length < PAGE_SIZE) break // última página
    } catch {
      break
    }
  }
  return units
}

/**
 * Retorna os itens de um plano específico (unidade).
 * Endpoint: GET /v1/orgaos/{cnpj}/pca/{ano}/{sequencial}/itens
 */
export async function fetchPcaItems(
  cnpj: string,
  ano: number,
  sequencial: number,
  maxPages = 30,
): Promise<PcaItem[]> {
  const PAGE_SIZE = 50
  const baseUrl = `${PCA_API}/orgaos/${cnpj}/pca/${ano}/${sequencial}/itens`

  const parsePage = (raw: unknown): PcaItem[] => {
    const list = Array.isArray(raw) ? raw : ((raw as Record<string, unknown>)?.value ?? []) as unknown[]
    if (!Array.isArray(list)) return []
    return list.map((i: unknown) => {
      const r = i as Record<string, unknown>
      const descricao = (r.descricao as string)?.trim()
        || (r.pdmDescricao as string)?.trim()
        || (r.classificacaoSuperiorNome as string)?.trim()
        || "Item sem descrição"
      return {
        cnpj,
        anoPca: ano,
        sequencialPca: sequencial,
        numeroItem: r.numeroItem as number,
        descricao,
        valorTotal: (r.valorTotal as number) ?? 0,
        categoriaItemPcaNome: r.categoriaItemPcaNome as string | undefined,
        dataDesejada: r.dataDesejada as string | undefined,
      }
    })
  }

  const fetchPage = async (pagina: number): Promise<PcaItem[]> => {
    try {
      const res = await fetch(`${baseUrl}?pagina=${pagina}&tamanhoPagina=${PAGE_SIZE}`,
        { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(PNCP_TIMEOUT_MS) })
      if (!res.ok) return []
      const json = await res.json().catch(() => null)
      return parsePage(json)
    } catch { return [] }
  }

  // Busca página 1 para saber se há mais
  const first = await fetchPage(1)
  if (first.length < PAGE_SIZE) return first

  // Busca resto em paralelo (até maxPages)
  const restNums = Array.from({ length: maxPages - 1 }, (_, i) => i + 2)
  const restResults = await Promise.all(restNums.map(fetchPage))

  const all = [...first]
  for (const page of restResults) {
    if (page.length === 0) break
    all.push(...page)
    if (page.length < PAGE_SIZE) break
  }
  return all
}

/**
 * URL de visualização do PCA de um órgão no portal PNCP.
 * Formato descoberto: https://pncp.gov.br/app/pca/{cnpj}/{ano}
 */
export function buildPcaUrl(cnpj: string, ano: number): string {
  return `https://pncp.gov.br/app/pca/${cnpj}/${ano}`
}

/**
 * Matching de itens PCA contra keywords (normalizado, case-insensitive).
 */
export function matchPcaItems(
  items: PcaItem[],
  keywords: string[],
): Array<{ item: PcaItem; keyword: string }> {
  const normalize = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  const nkw = keywords.map((k) => ({ original: k, n: normalize(k) }))
  const results: Array<{ item: PcaItem; keyword: string }> = []
  for (const item of items) {
    const text = normalize(item.descricao)
    for (const { original, n } of nkw) {
      if (text.includes(n)) {
        results.push({ item, keyword: original })
        break
      }
    }
  }
  return results
}

// ─── Extração de Marca e Modelo do texto de objeto/descrição ──────────────────

const MARCAS_LICITACAO: string[] = [
  // Informática
  "Dell", "HP", "Hewlett-Packard", "Lenovo", "Acer", "Asus", "Samsung", "LG",
  "Apple", "Microsoft", "Cisco", "TP-Link", "D-Link", "Intelbras", "Positivo",
  "Multilaser", "Elgin", "Epson", "Canon", "Brother", "Xerox", "Kyocera",
  "Ricoh", "Lexmark", "Zebra", "Datalogic", "Honeywell", "Bematech", "Gertec",
  "Toshiba", "Panasonic", "Sony", "AOC", "Philips", "ViewSonic", "BenQ",
  "Logitech", "Razer", "Corsair", "Kingston", "Seagate", "WD", "SanDisk",
  "Intel", "AMD", "NVIDIA", "Huawei", "ZTE", "Motorola", "Nokia", "Siemens",
  // Mobiliário
  "Frisokar", "Cavaletti", "Plaxmetal", "Digitron", "Giroflex", "Brizza",
  // Veículos
  "Volkswagen", "Ford", "Chevrolet", "Fiat", "Toyota", "Renault", "Hyundai",
  "Honda", "Nissan", "Peugeot", "Citroën", "Mitsubishi", "Kia", "Volvo",
  "Mercedes-Benz", "Mercedes", "Iveco", "Agrale", "Marcopolo",
  // Eletrodomésticos / Climatização
  "Brastemp", "Consul", "Electrolux", "Midea", "Springer", "Daikin",
  "Fujitsu", "Carrier", "York", "Hitachi", "Trane",
  // Geração / Energia
  "Stemac", "Cummins", "Caterpillar", "CAT", "WEG", "Schneider", "ABB",
  // Saúde / Lab
  "Siemens Healthineers", "Philips Healthcare", "GE Healthcare", "Mindray",
  "Medtronic", "Abbott", "Roche", "Becton Dickinson", "BD",
];

/**
 * Extrai marca e modelo de um texto de objeto/descrição de licitação.
 * Usa dicionário de marcas comuns em licitações brasileiras.
 *
 * Exemplo: "Notebook Dell Inspiron 15 3000, Intel Core i5"
 *   → { marca: "Dell", modelo: "Inspiron 15 3000" }
 */
export function extractMarcaModelo(
  texto: string,
): { marca: string | null; modelo: string | null } {
  if (!texto) return { marca: null, modelo: null }

  const norm = texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()

  for (const marca of MARCAS_LICITACAO) {
    const marcaNorm = marca.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    const idx = norm.indexOf(marcaNorm)
    if (idx === -1) continue

    // Verifica word boundary (não pode estar colado a outro caractere alfanum)
    const before = idx > 0 ? norm[idx - 1] : " "
    const after  = norm[idx + marcaNorm.length] ?? " "
    if (/[a-z0-9]/.test(before) || /[a-z0-9]/.test(after)) continue

    // Extrai modelo: palavras após a marca até vírgula/ponto/parêntese (máx 5 tokens)
    const afterBrand = texto.slice(idx + marca.length).trimStart()
    const mModelo = afterBrand.match(/^([A-Za-z0-9][\w\s\-\.]{1,49}?)(?:\s*[,;(]|$)/)
    const modelo = mModelo ? mModelo[1].trim().replace(/\s+/g, " ").slice(0, 50) : null

    return { marca, modelo: modelo || null }
  }

  return { marca: null, modelo: null }
}

// ─── Última homologação de um fornecedor ──────────────────────────────────────

export interface UltimaHomologacao {
  objeto:               string | null
  valor:                number | null
  nomeOrgao:            string | null
  cnpjOrgao:            string | null
  uf:                   string | null
  // data de assinatura do contrato (sempre disponível)
  dataAssinatura:       string | null
  // data exata da homologação (requer chamada extra à API)
  dataResultadoCompra:  string | null
  // situação: "Homologada", "Encerrada", etc.
  situacao:             string | null
  // link direto no portal PNCP
  pncpUrl:              string | null
  numeroControle:       string | null
}

/**
 * Busca a última homologação de um fornecedor pelo CNPJ.
 *
 * Fluxo:
 * 1. Pesquisa contratos via /api/search (por CNPJ do fornecedor)
 * 2. Pega o mais recente (ordenação -data)
 * 3. Extrai a referência da compra do numero_controle_pncp
 * 4. Chama /orgaos/{cnpjOrgao}/compras/{ano}/{seq} para obter dataResultadoCompra
 *
 * Fonte primária: cache interno (PncpContractDetail) via parâmetro opcional.
 * Fallback: API ao vivo.
 */
export async function fetchUltimaHomologacao(
  cnpjFornecedor: string,
  cachedContratos?: Array<{
    objeto: string | null;
    valor: number | null;
    nomeOrgao: string | null;
    cnpjOrgao: string | null;
    uf: string | null;
    dataAssinatura: string | null;
    numeroControle: string;
  }>,
): Promise<UltimaHomologacao | null> {
  const SEARCH = "https://pncp.gov.br/api/search/"
  const API    = "https://pncp.gov.br/api/pncp/v1"

  // ── 1. Encontra o contrato mais recente ────────────────────────────────────
  let contratoRaw: {
    objeto: string | null;
    valor: number | null;
    nomeOrgao: string | null;
    cnpjOrgao: string | null;
    uf: string | null;
    dataAssinatura: string | null;
    numeroControle: string | null;
  } | null = null

  // Tenta cache primeiro
  if (cachedContratos && cachedContratos.length > 0) {
    const sorted = [...cachedContratos].sort((a, b) => {
      const da = a.dataAssinatura ? new Date(a.dataAssinatura).getTime() : 0
      const db = b.dataAssinatura ? new Date(b.dataAssinatura).getTime() : 0
      return db - da
    })
    const c = sorted[0]
    contratoRaw = {
      objeto:         c.objeto,
      valor:          c.valor,
      nomeOrgao:      c.nomeOrgao,
      cnpjOrgao:      c.cnpjOrgao,
      uf:             c.uf,
      dataAssinatura: c.dataAssinatura,
      numeroControle: c.numeroControle,
    }
  }

  // Fallback: busca ao vivo pela API de search do PNCP
  if (!contratoRaw) {
    try {
      const params = new URLSearchParams({
        q:               cnpjFornecedor,
        tipos_documento: "contrato",
        ordenacao:       "-data",
        pagina:          "1",
        tam_pagina:      "5",
      })
      const res = await fetch(`${SEARCH}?${params}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      })
      if (res.ok) {
        const json = await res.json().catch(() => null)
        const items: any[] = json?.items ?? []
        // Filtra pelo CNPJ exato do fornecedor
        const match = items.find(
          (i) => (i.ni_fornecedor ?? i.cnpjFornecedor ?? "").replace(/\D/g, "") === cnpjFornecedor,
        ) ?? items[0]
        if (match) {
          contratoRaw = {
            objeto:         match.objeto_contrato ?? match.objetoContrato ?? null,
            valor:          match.valor_global     ?? match.valorGlobal     ?? null,
            nomeOrgao:      match.orgao_entidade?.razao_social ?? match.nomeOrgao ?? null,
            cnpjOrgao:      (match.orgao_entidade?.cnpj ?? match.cnpjOrgao ?? "").replace(/\D/g, "") || null,
            uf:             match.unidade_orgao?.uf_sigla ?? match.uf ?? null,
            dataAssinatura: match.data_assinatura ?? match.dataAssinatura ?? null,
            numeroControle: match.numero_controle_pncp ?? match.numeroControle ?? null,
          }
        }
      }
    } catch { /* ignora */ }
  }

  if (!contratoRaw) return null

  // ── 2. Monta resultado base (sem data de homologação) ──────────────────────
  const result: UltimaHomologacao = {
    objeto:              contratoRaw.objeto,
    valor:               contratoRaw.valor,
    nomeOrgao:           contratoRaw.nomeOrgao,
    cnpjOrgao:           contratoRaw.cnpjOrgao,
    uf:                  contratoRaw.uf,
    dataAssinatura:      contratoRaw.dataAssinatura,
    dataResultadoCompra: null,
    situacao:            null,
    pncpUrl:             null,
    numeroControle:      contratoRaw.numeroControle,
  }

  // ── 3. Enriquece com data de homologação via /compras ──────────────────────
  // Tenta extrair referência da compra do numero_controle_pncp
  // Formato do contrato: {cnpjOrgao}-{modalidade}-{seqContrato}/{ano}
  // Para a compra vinculada, usamos o cnpjOrgao + buscamos pela API de contrato
  if (contratoRaw.cnpjOrgao && contratoRaw.numeroControle) {
    try {
      // Tenta via endpoint de detalhe do contrato:
      // GET /orgaos/{cnpjOrgao}/contratos/{ano}/{seq}
      const ctrl = contratoRaw.numeroControle
      const mCtrl = ctrl.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/)
      if (mCtrl) {
        const cnpjOrgao = mCtrl[1]
        const seq       = parseInt(mCtrl[2], 10)
        const ano       = parseInt(mCtrl[3], 10)

        const contratoRes = await fetch(
          `${API}/orgaos/${cnpjOrgao}/contratos/${ano}/${seq}`,
          { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8_000) },
        )
        if (contratoRes.ok) {
          const contratoDetalhe = await contratoRes.json().catch(() => null)

          // Pega referência da compra vinculada ao contrato
          const compra = contratoDetalhe?.compra
          if (compra?.cnpj && compra?.ano && compra?.sequencial) {
            const compraRes = await fetch(
              `${API}/orgaos/${compra.cnpj}/compras/${compra.ano}/${compra.sequencial}`,
              { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8_000) },
            )
            if (compraRes.ok) {
              const compraDetalhe = await compraRes.json().catch(() => null)
              result.dataResultadoCompra = compraDetalhe?.dataResultadoCompra ?? null
              result.situacao            = compraDetalhe?.situacaoCompraDescricao ?? null
              result.pncpUrl             = buildPncpUrl(compra.cnpj, compra.ano, compra.sequencial)
            }
          }
        }
      }
    } catch { /* enriquecimento opcional — não quebra se falhar */ }
  }

  return result
}


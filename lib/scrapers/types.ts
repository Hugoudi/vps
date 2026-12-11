/**
 * lib/scrapers/types.ts
 *
 * Interface comum para todos os scrapers de portais.
 * Cada scraper recebe a configuração do portal e a lista de keywords
 * da organização, e retorna licitações normalizadas.
 */

export interface ScraperPortal {
  id: string;
  plataforma: string;
  nome: string;
  baseUrl: string;
  municipio?: string | null;
  uf?: string | null;
}

export interface ScraperKeyword {
  keyword: string;
  uf?: string | null;
  valorMaximo?: number | null;
}

/** Licitação normalizada retornada por qualquer scraper */
export interface LicitacaoScrapada {
  /** ID único no portal de origem (usado para deduplicação) */
  portalExternalId: string;
  orgaoNome: string;
  objeto: string;
  modalidade?: string;
  valorEstimado?: number;
  dataPublicacao?: Date;
  dataEncerramentoProposta?: Date;
  /** URL direta do edital (PDF ou página de detalhes) */
  urlEdital?: string;
  /** URL da licitação no portal */
  urlPortal: string;
  /** Keyword que fez match */
  matchedKeyword: string;
  /** Score de relevância 0-100 */
  score?: number;
  tags?: string[];
  /** Itens/lotes da licitação (quando disponíveis) */
  itens?: { descricao: string; quantidade?: number; valorUnitario?: number }[];
}

/** Resultado de uma execução do scraper */
export interface ScraperResult {
  portalId: string;
  success: boolean;
  licitacoes: LicitacaoScrapada[];
  error?: string;
  durationMs: number;
}

/** Interface que todo scraper deve implementar */
export interface IPortalScraper {
  readonly plataforma: string;

  /**
   * Executa o scraping para um portal e lista de keywords.
   * @param portal - configuração do portal (URL, município, etc.)
   * @param keywords - palavras-chave da organização para filtrar
   * @param workerUrl - URL do scraper-worker (Playwright) para portais que exigem browser
   */
  scrape(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    workerUrl?: string,
  ): Promise<ScraperResult>;
}

export const EMPTY_KEYWORD: ScraperKeyword = { keyword: "", uf: null, valorMaximo: null };

/** Retorna keywords efetivas: se vazio, usa uma keyword vazia que casa com tudo */
export function getEffectiveKeywords(keywords: ScraperKeyword[]): ScraperKeyword[] {
  return keywords.length ? keywords : [EMPTY_KEYWORD];
}

/** Calcula score 0-100 para uma licitação com base na keyword e valor */
export function calcularScore(
  objeto: string,
  keyword: string,
  valorEstimado?: number,
  dataEncerramento?: Date,
): number {
  let score = 50;

  // Keyword no início do objeto é mais relevante
  const obj = objeto.toLowerCase();
  const kw = keyword.toLowerCase();
  if (obj.startsWith(kw)) score += 20;
  else if (obj.includes(kw)) score += 10;

  // Valor alto = mais relevante (até +15)
  if (valorEstimado) {
    if (valorEstimado > 500_000) score += 15;
    else if (valorEstimado > 100_000) score += 10;
    else if (valorEstimado > 10_000) score += 5;
  }

  // Prazo próximo (urgência) = +15
  if (dataEncerramento) {
    const dias = Math.ceil((dataEncerramento.getTime() - Date.now()) / 86_400_000);
    if (dias > 0 && dias <= 3) score += 15;
    else if (dias <= 7) score += 10;
    else if (dias <= 14) score += 5;
  }

  return Math.min(100, Math.max(0, score));
}

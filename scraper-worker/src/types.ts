/**
 * scraper-worker/src/types.ts
 *
 * Tipos compartilhados entre o worker e os scrapers Playwright.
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

export interface LicitacaoScrapada {
  portalExternalId: string;
  orgaoNome: string;
  objeto: string;
  modalidade?: string;
  valorEstimado?: number;
  dataPublicacao?: string;
  dataEncerramentoProposta?: string;
  urlEdital?: string;
  urlPortal: string;
  matchedKeyword: string;
  score: number;
  tags: string[];
  /** Itens/lotes da licitação (quando disponíveis) */
  itens?: { descricao: string; quantidade?: number; valorUnitario?: number }[];
}

export interface ScrapeRequest {
  plataforma: string;
  portal: ScraperPortal;
  keywords: ScraperKeyword[];
}

export interface ScrapeResponse {
  licitacoes: LicitacaoScrapada[];
}

export interface IPlaywrightScraper {
  scrape(
    portal: ScraperPortal,
    keywords: ScraperKeyword[]
  ): Promise<LicitacaoScrapada[]>;
}

/**
 * lib/scrapers/portal-caixa.ts
 *
 * Scraper para Portal de Licitações da Caixa Econômica Federal.
 * URL: https://www.caixa.gov.br/site/Paginas/downloads.aspx?category_id=227
 *
 * A Caixa publica editais de licitação e contratações para projetos financiados.
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";

export class PortalCaixaScraper implements IPortalScraper {
  readonly plataforma = "PORTAL_CAIXA";

  async scrape(
    portal: ScraperPortal,
    _keywords: ScraperKeyword[],
    _workerUrl?: string,
  ): Promise<ScraperResult> {
    const t0 = Date.now();
    try {
      const url = "https://www.caixa.gov.br/site/Paginas/downloads.aspx?category_id=227";
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124",
          Accept: "text/html",
        },
        signal: AbortSignal.timeout(20_000),
      });

      if (!res.ok) {
        return { portalId: portal.id, success: false, error: `Portal Caixa HTTP ${res.status}`, licitacoes: [], durationMs: Date.now() - t0 };
      }

      const html = await res.text();
      const licitacoes: LicitacaoScrapada[] = [];

      const links = html.matchAll(/<a[^>]*href="([^"]*(?:edital|licitacao|pregao)[^"]*\.(?:pdf|doc|docx|zip))"[^>]*>([\s\S]*?)<\/a>/gi);
      const seen = new Set<string>();

      for (const m of links) {
        const href = m[1];
        const text = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        if (text.length < 5) continue;

        const id = `CAIXA-${Buffer.from(href).toString("base64").substring(0, 16)}`;
        if (seen.has(id)) continue;
        seen.add(id);

        licitacoes.push({
          portalExternalId: id,
          orgaoNome: "Caixa Econômica Federal",
          objeto: text.substring(0, 300),
          modalidade: "Licitação",
          urlEdital: href.startsWith("http") ? href : `https://www.caixa.gov.br${href}`,
          urlPortal: "https://www.caixa.gov.br",
          matchedKeyword: "",
          tags: ["Caixa", "Federal"],
        });
      }

      return { portalId: portal.id, success: true, licitacoes, error: undefined, durationMs: Date.now() - t0 };
    } catch (err: any) {
      return { portalId: portal.id, success: false, error: err.message, licitacoes: [], durationMs: Date.now() - t0 };
    }
  }
}

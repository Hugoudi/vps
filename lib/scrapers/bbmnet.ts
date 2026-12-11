/**
 * lib/scrapers/bbmnet.ts
 *
 * Scraper para BBMNET (plataforma de licitações eletrônicas).
 * URL: https://bbmnet.com.br/
 *
 * BBMNET é usado por diversos órgãos públicos para licitações eletrônicas.
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";

export class BbmnetScraper implements IPortalScraper {
  readonly plataforma = "BBMNET";

  async scrape(
    portal: ScraperPortal,
    _keywords: ScraperKeyword[],
    _workerUrl?: string,
  ): Promise<ScraperResult> {
    const t0 = Date.now();
    try {
      const url = "https://bbmnet.com.br/";
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124",
          Accept: "text/html",
        },
        signal: AbortSignal.timeout(20_000),
      });

      if (!res.ok) {
        return { portalId: portal.id, success: false, error: `BBMNET HTTP ${res.status}`, licitacoes: [], durationMs: Date.now() - t0 };
      }

      const html = await res.text();
      const licitacoes: LicitacaoScrapada[] = [];

      // Extrai links de editais/processos
      const links = html.matchAll(/<a[^>]*href="([^"]*(?:edital|processo|licitacao)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi);
      const seen = new Set<string>();

      for (const m of links) {
        const href = m[1];
        const text = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

        if (text.length < 5) continue;

        const id = `BBMNET-${Buffer.from(href).toString("base64").substring(0, 16)}`;
        if (seen.has(id)) continue;
        seen.add(id);

        licitacoes.push({
          portalExternalId: id,
          orgaoNome: "BBMNET",
          objeto: text.substring(0, 300),
          modalidade: /pregao/i.test(text) ? "Pregão - Eletrônico" : "Licitação",
          urlEdital: href.startsWith("http") ? href : `https://bbmnet.com.br${href}`,
          urlPortal: "https://bbmnet.com.br",
          matchedKeyword: "",
          tags: ["BBMNET"],
        });
      }

      return { portalId: portal.id, success: true, licitacoes, error: undefined, durationMs: Date.now() - t0 };
    } catch (err: any) {
      return { portalId: portal.id, success: false, error: err.message, licitacoes: [], durationMs: Date.now() - t0 };
    }
  }
}

/**
 * lib/scrapers/siga-rj.ts
 *
 * Scraper para SIGA-RJ (Sistema Integrado de Gestão Administrativa do Rio de Janeiro).
 * URL: https://www.compras.rj.gov.br
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";

export class SigaRjScraper implements IPortalScraper {
  readonly plataforma = "SIGA_RJ";

  async scrape(
    portal: ScraperPortal,
    _keywords: ScraperKeyword[],
    _workerUrl?: string,
  ): Promise<ScraperResult> {
    const t0 = Date.now();
    try {
      const url = "https://www.compras.rj.gov.br";
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124",
          Accept: "text/html",
        },
        signal: AbortSignal.timeout(20_000),
      });

      if (!res.ok) {
        return { portalId: portal.id, success: false, error: `SIGA-RJ HTTP ${res.status}`, licitacoes: [], durationMs: Date.now() - t0 };
      }

      const html = await res.text();
      const licitacoes: LicitacaoScrapada[] = [];

      const links = html.matchAll(/<a[^>]*href="([^"]*(?:licitacao|edital|pregao|processo)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi);
      const seen = new Set<string>();

      for (const m of links) {
        const href = m[1];
        const text = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        if (text.length < 5) continue;

        const id = `SIGA_RJ-${Buffer.from(href).toString("base64").substring(0, 16)}`;
        if (seen.has(id)) continue;
        seen.add(id);

        licitacoes.push({
          portalExternalId: id,
          orgaoNome: "Governo do Estado do Rio de Janeiro",
          objeto: text.substring(0, 300),
          modalidade: /pregao/i.test(text) ? "Pregão - Eletrônico" : "Licitação",
          urlEdital: href.startsWith("http") ? href : `https://www.compras.rj.gov.br${href}`,
          urlPortal: "https://www.compras.rj.gov.br",
          matchedKeyword: "",
          tags: ["SIGA-RJ", "RJ"],
        });
      }

      return { portalId: portal.id, success: true, licitacoes, error: undefined, durationMs: Date.now() - t0 };
    } catch (err: any) {
      return { portalId: portal.id, success: false, error: err.message, licitacoes: [], durationMs: Date.now() - t0 };
    }
  }
}

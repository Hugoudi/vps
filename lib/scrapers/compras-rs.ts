/**
 * lib/scrapers/compras-rs.ts
 *
 * Scraper para Compras Eletrônicas RS (governo do Rio Grande do Sul).
 * URL: https://www.compras.rs.gov.br/editais/pesquisar
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";

export class ComprasRsScraper implements IPortalScraper {
  readonly plataforma = "COMPRAS_RS";

  async scrape(
    portal: ScraperPortal,
    _keywords: ScraperKeyword[],
    _workerUrl?: string,
  ): Promise<ScraperResult> {
    const t0 = Date.now();
    try {
      const url = "https://www.compras.rs.gov.br/editais/pesquisar";
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124",
          Accept: "text/html",
        },
        signal: AbortSignal.timeout(20_000),
      });

      if (!res.ok) {
        return { portalId: portal.id, success: false, error: `Compras RS HTTP ${res.status}`, licitacoes: [], durationMs: Date.now() - t0 };
      }

      const html = await res.text();
      const licitacoes: LicitacaoScrapada[] = [];

      // Extrai links de editais
      const links = html.matchAll(/<a[^>]*href="([^"]*\/editais\/[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi);
      const seen = new Set<string>();

      for (const m of links) {
        const href = m[1];
        const text = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

        if (text.length < 5) continue;
        if (!/licit|edital|pregao|concorrencia|dispensa/i.test(text)) continue;

        const id = `COMPRAS_RS-${Buffer.from(href).toString("base64").substring(0, 16)}`;
        if (seen.has(id)) continue;
        seen.add(id);

        licitacoes.push({
          portalExternalId: id,
          orgaoNome: "Governo do Estado do Rio Grande do Sul",
          objeto: text.substring(0, 300),
          modalidade: /pregao/i.test(text) ? "Pregão - Eletrônico" : /concorrencia/i.test(text) ? "Concorrência" : "Licitação",
          urlEdital: href.startsWith("http") ? href : `https://www.compras.rs.gov.br${href}`,
          urlPortal: "https://www.compras.rs.gov.br",
          matchedKeyword: "",
          tags: ["Compras RS", "RS"],
        });
      }

      return { portalId: portal.id, success: true, licitacoes, error: undefined, durationMs: Date.now() - t0 };
    } catch (err: any) {
      return { portalId: portal.id, success: false, error: err.message, licitacoes: [], durationMs: Date.now() - t0 };
    }
  }
}

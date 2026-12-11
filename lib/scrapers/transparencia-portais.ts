/**
 * lib/scrapers/transparencia-portais.ts
 *
 * Scraper genérico para portais de transparência estaduais e municipais.
 * Este é o MULTIPLICADOR — cada portal de transparência cobre um município/estado.
 *
 * No Licitante Prime, os 6.000 sites são majoritariamente portais de transparência
 * municipais. Este scraper genérico cobre os padrões mais comuns:
 * - Portal da Transparência (transparencia.gov.br)
 * - Plataforma Betha (e-gov.betha.com.br)
 * - Plataforma IPM (ipm.com.br)
 * - Portal TCE estaduais
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";

export class TransparenciaPortaisScraper implements IPortalScraper {
  readonly plataforma = "TRANSPARENCIA_PORTAIS";

  async scrape(
    portal: ScraperPortal,
    _keywords: ScraperKeyword[],
    _workerUrl?: string,
  ): Promise<ScraperResult> {
    const t0 = Date.now();
    try {
      const baseUrl = portal.baseUrl;
      const res = await fetch(baseUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124",
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "pt-BR,pt;q=0.9",
        },
        signal: AbortSignal.timeout(15_000),
        redirect: "follow",
      });

      if (!res.ok) {
        return { portalId: portal.id, success: false, error: `Transparência HTTP ${res.status}`, licitacoes: [], durationMs: Date.now() - t0 };
      }

      const html = await res.text();
      const licitacoes: LicitacaoScrapada[] = [];

      // Padrões comuns em portais de transparência
      const patterns = [
        /<a[^>]*href="([^"]*(?:licitacao|licitacoes|editais|pregao)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi,
        /<a[^>]*href="([^"]*(?:compras|contratacao|processo-licitatorio)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi,
      ];

      const seen = new Set<string>();

      for (const pattern of patterns) {
        const links = html.matchAll(pattern);
        for (const m of links) {
          const href = m[1];
          const text = m[2].replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

          if (text.length < 5) continue;
          if (!/licit|edital|pregao|compra|contratacao|processo/i.test(text)) continue;

          const id = `TRANSP-${Buffer.from(href).toString("base64").substring(0, 16)}`;
          if (seen.has(id)) continue;
          seen.add(id);

          const fullUrl = href.startsWith("http") ? href : href.startsWith("/") ? `${new URL(baseUrl).origin}${href}` : `${baseUrl}${href}`;

          licitacoes.push({
            portalExternalId: id,
            orgaoNome: portal.nome || new URL(baseUrl).hostname,
            objeto: text.substring(0, 300),
            modalidade: /pregao/i.test(text) ? "Pregão - Eletrônico" : /concorrencia/i.test(text) ? "Concorrência" : /dispensa/i.test(text) ? "Dispensa" : "Licitação",
            urlEdital: fullUrl,
            urlPortal: baseUrl,
            matchedKeyword: "",
            tags: ["Transparência", portal.uf].filter(Boolean) as string[],
          });
        }
      }

      return { portalId: portal.id, success: true, licitacoes, error: undefined, durationMs: Date.now() - t0 };
    } catch (err: any) {
      return { portalId: portal.id, success: false, error: err.message, licitacoes: [], durationMs: Date.now() - t0 };
    }
  }
}

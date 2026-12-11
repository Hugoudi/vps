/**
 * lib/scrapers/bec-sp.ts
 *
 * Scraper para BEC-SP (Bolsa Eletrônica de Compras do Estado de São Paulo).
 * URL: https://www.bec.sp.gov.br/BECSP/Home/Home.aspx
 *
 * O BEC-SP é um dos maiores portais de licitação do Brasil (governo de SP).
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";

export class BecSpScraper implements IPortalScraper {
  readonly plataforma = "BEC_SP";

  async scrape(
    portal: ScraperPortal,
    _keywords: ScraperKeyword[],
    _workerUrl?: string,
  ): Promise<ScraperResult> {
    const t0 = Date.now();
    try {
      // BEC-SP usa ASP.NET WebForms — a listagem de editais é em uma página específica
      const url = "https://www.bec.sp.gov.br/BECSP/ListaEditais/ListaEditais.aspx";
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124",
          Accept: "text/html",
        },
        signal: AbortSignal.timeout(20_000),
      });

      if (!res.ok) {
        return { portalId: portal.id, success: false, error: `BEC-SP HTTP ${res.status}`, licitacoes: [], durationMs: Date.now() - t0 };
      }

      const html = await res.text();
      const licitacoes: LicitacaoScrapada[] = [];

      // BEC-SP tem tabelas com editais — extrai links e textos
      const rows = html.matchAll(/<tr[^>]*>[\s\S]*?<\/tr>/gi);
      for (const row of rows) {
        const tr = row[0];
        const cells = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) =>
          m[1].replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim(),
        );

        if (cells.length < 3) continue;

        // Procura por número de edital (formato: PE-XX-YYYY ou similar)
        const editalMatch = cells.find((c) => /\d+\/\d{4}|PE-\d+|CV-\d+/i.test(c));
        if (!editalMatch) continue;

        const objeto = cells.reduce((a, b) => (b.length > a.length ? b : a), "");
        if (objeto.length < 10) continue;

        const linkMatch = tr.match(/href="([^"]*(?:Detalhe|Visualizar|Edital)[^"]*)"/i);
        const dataMatch = cells.find((c) => /\d{2}\/\d{2}\/\d{4}/.test(c));

        licitacoes.push({
          portalExternalId: `BEC_SP-${editalMatch.replace(/\s+/g, "")}`,
          orgaoNome: cells[1] || "Governo do Estado de São Paulo",
          objeto: objeto.substring(0, 500),
          modalidade: /pregao/i.test(editalMatch) ? "Pregão - Eletrônico" : /concorrencia/i.test(editalMatch) ? "Concorrência" : "Licitação",
          dataPublicacao: dataMatch ? parseBRDate(dataMatch) : undefined,
          urlEdital: linkMatch ? `https://www.bec.sp.gov.br${linkMatch[1]}` : undefined,
          urlPortal: "https://www.bec.sp.gov.br/BECSP",
          matchedKeyword: "",
          tags: ["BEC-SP", "SP"],
        });
      }

      return { portalId: portal.id, success: true, licitacoes, error: undefined, durationMs: Date.now() - t0 };
    } catch (err: any) {
      return { portalId: portal.id, success: false, error: err.message, licitacoes: [], durationMs: Date.now() - t0 };
    }
  }
}

function parseBRDate(s: string): Date | undefined {
  const m = s.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return undefined;
  return new Date(`${m[3]}-${m[2]}-${m[1]}T00:00:00-03:00`);
}

/**
 * lib/scrapers/tce-pr.ts
 *
 * Scraper para TCE-PR - Portal de Licitações e Contratos.
 * URL: https://pncp.tce.pr.gov.br/ConsultaPublicaEditais/List
 *
 * Estrategia: GET na pagina publica de consulta de editais.
 * Estrutura HTML: <table> com rows <tr>, cada row = 1 edital.
 * Links de detalhe: /ConsultaPublicaEditais/DetalheEdital?idEdital=X
 *
 * Funciona em Vercel serverless (HTTP direto, sem browser).
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

function htmlDecode(s: string): string {
  return s
    .replace(/&#x([0-9A-Fa-f]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&nbsp;/gi, " ")
    .trim();
}

function extractTdTexts(tr: string): string[] {
  return [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)]
    .map(m => htmlDecode(m[1].replace(/<[^>]+>/g, "").trim()));
}

function parseValor(s: string): number | undefined {
  const m = s.match(/R?\$\s*([\d.,]+)/);
  if (!m) return undefined;
  const num = parseFloat(m[1].replace(/\./g, "").replace(",", "."));
  return isNaN(num) ? undefined : num;
}

export class TcePRScraper implements IPortalScraper {
  readonly plataforma = "TCE_PR";

  async scrape(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    _workerUrl?: string,
  ): Promise<ScraperResult> {
    const t0 = Date.now();
    try {
      const base = portal.baseUrl.replace(/\/$/, "");
      // Se baseUrl ja aponta para o pncp.tce.pr.gov.br, usa direto
      // Senao fallback para o endpoint confirmado
      const url = base.includes("pncp.tce.pr.gov.br")
        ? `${base}/ConsultaPublicaEditais/List`
        : `https://pncp.tce.pr.gov.br/ConsultaPublicaEditais/List`;

      const resp = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124",
          "Accept": "text/html",
          "Accept-Language": "pt-BR,pt;q=0.9",
        },
        signal: AbortSignal.timeout(20_000),
      });

      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

      const html = await resp.text();

      // Extrai a tabela de editais
      const tableMatch = html.match(/<table[^>]*>([\s\S]*?)<\/table>/i);
      if (!tableMatch) throw new Error("Tabela de editais não encontrada");

      const rows = [...tableMatch[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(m => m[0]);

      const found: LicitacaoScrapada[] = [];
      const effectiveKeywords = getEffectiveKeywords(keywords);

      for (const tr of rows) {
        const cols = extractTdTexts(tr);
        if (cols.length < 4) continue;

        // Estrutura: [numero] [tipo] [modalidade] [titulo] [objeto] [status] [valor] [link]
        const numero     = cols[0] ?? "";
        const tipo       = cols[1] ?? "";
        const modalidade = cols[2] ?? "";
        const titulo     = cols[3] ?? "";
        const objeto     = cols[4] ?? titulo;
        const status     = cols[5] ?? "";
        const valorStr   = cols[6] ?? "";

        // Extrai link de detalhe
        const linkMatch = tr.match(/href=['"]([^'"]*DetalheEdital[^'"]*)['"]/i);
        const urlPortal = linkMatch ? new URL(linkMatch[1], base).toString() : url;

        // Filtra por keyword
        const kwMatch = effectiveKeywords.find(kw =>
          kw.keyword === "" ||
          objeto.toLowerCase().includes(kw.keyword.toLowerCase()) ||
          titulo.toLowerCase().includes(kw.keyword.toLowerCase()) ||
          modalidade.toLowerCase().includes(kw.keyword.toLowerCase())
        );
        if (!kwMatch) continue;

        const externalId = `tce-pr-${numero}`.replace(/\s+/g, "-").toLowerCase();
        const valor = parseValor(valorStr);

        found.push({
          portalExternalId: externalId,
          orgaoNome: "TCE-PR",
          objeto: `${titulo} - ${objeto}`.slice(0, 500),
          modalidade: `${tipo} - ${modalidade}`.trim(),
          valorEstimado: valor,
          urlPortal,
          urlEdital: urlPortal,
          matchedKeyword: kwMatch.keyword,
          score: calcularScore(objeto, kwMatch.keyword, valor),
          tags: ["tce-pr", status ? status.toLowerCase() : ""].filter(Boolean),
        });
      }

      return {
        portalId: portal.id,
        success: true,
        licitacoes: found,
        durationMs: Date.now() - t0,
      };
    } catch (err: any) {
      return {
        portalId: portal.id,
        success: false,
        licitacoes: [],
        error: `TCE-PR scrape falhou: ${err.message}`,
        durationMs: Date.now() - t0,
      };
    }
  }
}

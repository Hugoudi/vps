/**
 * lib/scrapers/tce-go.ts
 *
 * Scraper para o portal TCE-GO (portal.tce.go.gov.br/licitacoes/licitacoes).
 * O TCE-GO publica editais de licitação e atos de contratação direta.
 *
 * URL confirmada: https://portal.tce.go.gov.br/licitacoes/licitacoes
 * URL antiga (licitacoes.tce.go.gov.br) foi desativada — DNS não resolve mais.
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

const TCE_GO_DEFAULT_URL = "https://portal.tce.go.gov.br/licitacoes/licitacoes";

function htmlDecode(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&nbsp;/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseDate(s: string): Date | undefined {
  // DD/MM/YYYY ou YYYY-MM-DD
  let m = s.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return new Date(`${m[3]}-${m[2]}-${m[1]}T00:00:00-03:00`);
  m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00-03:00`);
  return undefined;
}

export class TceGOScraper implements IPortalScraper {
  readonly plataforma = "TCE_GO";

  async scrape(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    workerUrl?: string,
  ): Promise<ScraperResult> {
    const t0 = Date.now();

    if (workerUrl) {
      return this.scrapeViaWorker(portal, keywords, workerUrl, t0);
    }

    try {
      return await this.scrapeViaHtml(portal, keywords, t0);
    } catch (err: any) {
      return {
        portalId: portal.id,
        success: false,
        licitacoes: [],
        error: `TCE-GO scrape falhou: ${err.message}`,
        durationMs: Date.now() - t0,
      };
    }
  }

  private async scrapeViaHtml(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    t0: number,
  ): Promise<ScraperResult> {
    const base = portal.baseUrl?.includes("tce.go.gov.br") ? portal.baseUrl : TCE_GO_DEFAULT_URL;

    const resp = await fetch(base, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124",
        Accept: "text/html",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (!resp.ok) {
      return {
        portalId: portal.id,
        success: false,
        licitacoes: [],
        error: `TCE-GO HTTP ${resp.status}`,
        durationMs: Date.now() - t0,
      };
    }

    const html = await resp.text();
    const licitacoes = this.parseTceGoHtml(html, base);
    const filtered = this.filterByKeywords(licitacoes, keywords);

    return {
      portalId: portal.id,
      success: true,
      licitacoes: filtered,
      durationMs: Date.now() - t0,
    };
  }

  /**
   * Parseia HTML do TCE-GO.
   * O portal usa Liferay. Editais são publicados como documentos PDF com links.
   * Procura por links para PDFs de editais e extrai informações do contexto.
   */
  private parseTceGoHtml(html: string, baseUrl: string): LicitacaoScrapada[] {
    const results: LicitacaoScrapada[] = [];
    const seen = new Set<string>();

    // 1. Procurar por links para documentos de edital (PDF)
    const pdfLinks = html.matchAll(/<a[^>]*href="([^"]*\.pdf[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi);
    for (const match of pdfLinks) {
      const href = match[1];
      const linkText = htmlDecode(match[2]);

      if (!/edital|licit|pregao|concorrencia|dispensa|inexig/i.test(linkText) &&
          !/edital|licit|pregao/i.test(href)) continue;

      const fileName = href.split("/").pop() ?? href;
      const externalId = `TCEGO-${fileName.replace(/\.pdf.*$/i, "")}`;

      if (seen.has(externalId)) continue;
      seen.add(externalId);

      const urlEdital = href.startsWith("http") ? href : this.resolveUrl(href, baseUrl);

      results.push({
        portalExternalId: externalId,
        orgaoNome: "TCE-GO",
        objeto: linkText || fileName,
        modalidade: this.detectModalidade(linkText + " " + fileName),
        dataPublicacao: undefined,
        urlEdital,
        urlPortal: baseUrl,
        matchedKeyword: "",
        score: calcularScore(linkText, "", undefined, undefined),
        tags: ["TCE-GO", "GO"],
      });
    }

    // 2. Procurar por links para páginas de licitação
    const pageLinks = html.matchAll(/<a[^>]*href="([^"]*licitacao[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi);
    for (const match of pageLinks) {
      const href = match[1];
      const linkText = htmlDecode(match[2]);

      if (!linkText || linkText.length < 5) continue;
      if (/^(início|home|voltar|menu)$/i.test(linkText)) continue;

      const externalId = `TCEGO-PAGE-${Buffer.from(href).toString("base64").substring(0, 16)}`;
      if (seen.has(externalId)) continue;
      seen.add(externalId);

      const urlEdital = href.startsWith("http") ? href : this.resolveUrl(href, baseUrl);

      results.push({
        portalExternalId: externalId,
        orgaoNome: "TCE-GO",
        objeto: linkText,
        modalidade: this.detectModalidade(linkText),
        dataPublicacao: undefined,
        urlEdital,
        urlPortal: baseUrl,
        matchedKeyword: "",
        score: calcularScore(linkText, "", undefined, undefined),
        tags: ["TCE-GO", "GO"],
      });
    }

    return results.slice(0, 50);
  }

  private resolveUrl(href: string, baseUrl: string): string {
    if (href.startsWith("http")) return href;
    try {
      const u = new URL(baseUrl);
      if (href.startsWith("/")) return `${u.origin}${href}`;
      return `${u.origin}/${href}`;
    } catch {
      return href;
    }
  }

  private detectModalidade(text: string): string {
    const lower = text.toLowerCase();
    if (lower.includes("pregao")) return "Pregão - Eletrônico";
    if (lower.includes("concorrencia")) return "Concorrência";
    if (lower.includes("tomada")) return "Tomada de Preços";
    if (lower.includes("convite")) return "Convite";
    if (lower.includes("dispensa")) return "Dispensa de Licitação";
    if (lower.includes("inexigibilidade")) return "Inexigibilidade";
    return "Licitação";
  }

  private async scrapeViaWorker(portal: ScraperPortal, keywords: ScraperKeyword[], workerUrl: string, t0: number): Promise<ScraperResult> {
    const resp = await fetch(`${workerUrl}/scrape`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.SCRAPER_WORKER_SECRET ?? ""}` },
      body: JSON.stringify({ plataforma: "TCE_GO", portal, keywords }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!resp.ok) {
      return { portalId: portal.id, success: false, licitacoes: [], error: await resp.text(), durationMs: Date.now() - t0 };
    }
    const data = (await resp.json()) as { licitacoes: LicitacaoScrapada[] };
    return { portalId: portal.id, success: true, licitacoes: data.licitacoes ?? [], durationMs: Date.now() - t0 };
  }

  private filterByKeywords(licitacoes: LicitacaoScrapada[], keywords: ScraperKeyword[]): LicitacaoScrapada[] {
    const effective = getEffectiveKeywords(keywords);
    if (effective.length === 1 && !effective[0].keyword) return licitacoes;
    return licitacoes.filter((lic) =>
      effective.some((kw) => !kw.keyword || lic.objeto.toLowerCase().includes(kw.keyword.toLowerCase()))
    );
  }
}

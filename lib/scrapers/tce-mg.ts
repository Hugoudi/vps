/**
 * lib/scrapers/tce-mg.ts
 *
 * Scraper para o portal de Compras MG (compras.mg.gov.br).
 * O antigo portal licitacao.tce.mg.gov.br foi desativado — DNS não resolve mais.
 * O novo portal de compras do Estado de MG é compras.mg.gov.br.
 *
 * URL confirmada: https://compras.mg.gov.br
 * Portal de Compras MG: licitações e contratos do Estado de Minas Gerais.
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

const COMPRAS_MG_DEFAULT_URL = "https://compras.mg.gov.br";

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

function parseBRDate(s: string): Date | undefined {
  const m = s.match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  if (!m) return undefined;
  return new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4] ?? "00"}:${m[5] ?? "00"}:00-03:00`);
}

export class TceMGScraper implements IPortalScraper {
  readonly plataforma = "TCE_MG";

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
        error: `Compras MG scrape falhou: ${err.message}`,
        durationMs: Date.now() - t0,
      };
    }
  }

  private async scrapeViaHtml(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    t0: number,
  ): Promise<ScraperResult> {
    const base = portal.baseUrl?.includes("compras.mg.gov.br") ? portal.baseUrl : COMPRAS_MG_DEFAULT_URL;

    // Tentar página inicial e páginas comuns de licitações
    const possibleUrls = [
      base,
      `${base}/licitacoes`,
      `${base}/web/licitacoes`,
      `${base}/portal/licitacoes`,
    ];

    const licitacoes: LicitacaoScrapada[] = [];
    const seen = new Set<string>();
    let foundPage = false;

    for (const url of possibleUrls) {
      if (foundPage) break;
      try {
        const resp = await fetch(url, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124",
            Accept: "text/html",
            "Accept-Language": "pt-BR,pt;q=0.9",
          },
          signal: AbortSignal.timeout(15_000),
          redirect: "follow",
        });

        if (!resp.ok) continue;
        const html = await resp.text();

        // Verificar se tem conteúdo de licitação
        if (!/licit|compra|edital|pregao/i.test(html)) continue;

        foundPage = true;
        const extracted = this.parseComprasMgHtml(html, base);
        for (const lic of extracted) {
          if (!seen.has(lic.portalExternalId)) {
            seen.add(lic.portalExternalId);
            licitacoes.push(lic);
          }
        }
      } catch {
        // Continua para próxima URL
      }
    }

    const filtered = this.filterByKeywords(licitacoes, keywords);

    return {
      portalId: portal.id,
      success: licitacoes.length > 0,
      licitacoes: filtered,
      error: licitacoes.length === 0 ? "Compras MG: nenhum resultado (pode precisar Playwright)" : undefined,
      durationMs: Date.now() - t0,
    };
  }

  /**
   * Parseia HTML do Compras MG.
   * O portal é um sistema web que pode renderizar via JavaScript.
   * Extrai links e tabelas com dados de licitação.
   */
  private parseComprasMgHtml(html: string, baseUrl: string): LicitacaoScrapada[] {
    const results: LicitacaoScrapada[] = [];

    // 1. Procurar por links de licitação
    const linkMatches = html.matchAll(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi);
    for (const match of linkMatches) {
      const href = match[1];
      const linkText = htmlDecode(match[2]);

      if (!/licit|edital|pregao|concorrencia|dispensa|inexig|processo/i.test(href) &&
          !/licit|edital|pregao|concorrencia|dispensa|inexig/i.test(linkText)) continue;
      if (linkText.length < 5) continue;
      if (/^(início|home|voltar|menu|login|acessar)$/i.test(linkText)) continue;

      const externalId = `MG-${Buffer.from(href).toString("base64").substring(0, 16)}`;
      if (results.some((r) => r.portalExternalId === externalId)) continue;

      const urlEdital = href.startsWith("http") ? href : this.resolveUrl(href, baseUrl);

      // Extrair data do texto
      const dataMatch = linkText.match(/(\d{2}\/\d{2}\/\d{4})/);
      const dataPub = dataMatch ? parseBRDate(dataMatch[1]) : undefined;

      results.push({
        portalExternalId: externalId,
        orgaoNome: "Estado de Minas Gerais",
        objeto: linkText.substring(0, 300),
        modalidade: this.detectModalidade(linkText),
        dataPublicacao: dataPub,
        urlEdital,
        urlPortal: baseUrl,
        matchedKeyword: "",
        score: calcularScore(linkText, "", undefined, undefined),
        tags: ["Compras MG", "MG"],
      });
    }

    // 2. Procurar por tabelas
    const trMatches = html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
    for (const match of trMatches) {
      const tr = match[1];
      const tds = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => htmlDecode(m[1]));
      if (tds.length < 2) continue;

      const editalMatch = tds.find((t) => /\d+\/\d{4}|n[ºo°]\s*\d+/i.test(t));
      const objetoMatch = tds.find((t) => t.length > 20);
      if (!editalMatch || !objetoMatch) continue;

      const rowText = tds.join(" ");
      if (!/licit|edital|pregao|compra|processo/i.test(rowText)) continue;

      const dataMatch = tds.find((t) => /\d{2}\/\d{2}\/\d{4}/.test(t));
      const dataPub = dataMatch ? parseBRDate(dataMatch) : undefined;

      const linkMatch = tr.match(/href="([^"]*(?:edital|licitacao|detalhe|processo)[^"]*)"/i);
      const urlEdital = linkMatch ? this.resolveUrl(linkMatch[1], baseUrl) : undefined;

      const editalNum = editalMatch.match(/\d+\/\d{4}|n[ºo°]\s*\d+/i)?.[0] ?? `row-${results.length}`;
      const externalId = `MG-${editalNum.replace(/\s+/g, "")}`;
      if (results.some((r) => r.portalExternalId === externalId)) continue;

      results.push({
        portalExternalId: externalId,
        orgaoNome: tds[0] || "Estado de Minas Gerais",
        objeto: objetoMatch,
        modalidade: this.detectModalidade(rowText),
        dataPublicacao: dataPub,
        urlEdital,
        urlPortal: baseUrl,
        matchedKeyword: "",
        score: calcularScore(objetoMatch, "", undefined, undefined),
        tags: ["Compras MG", "MG"],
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
      body: JSON.stringify({ plataforma: "TCE_MG", portal, keywords }),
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

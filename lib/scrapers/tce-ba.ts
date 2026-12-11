/**
 * lib/scrapers/tce-ba.ts
 *
 * Scraper para o portal TCE-BA (www.tce.ba.gov.br/servicos/licitacoes).
 * O TCE-BA publica suas licitações em página HTML server-rendered.
 *
 * URL confirmada: https://www.tce.ba.gov.br/servicos/licitacoes
 * Estrutura: lista de licitações com links para detalhes.
 *
 * URL antiga (licon.tce.ba.gov.br) foi desativada — DNS não resolve mais.
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

const TCE_BA_DEFAULT_URL = "https://www.tce.ba.gov.br/servicos/licitacoes";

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

export class TceBAScraper implements IPortalScraper {
  readonly plataforma = "TCE_BA";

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
        error: `TCE-BA scrape falhou: ${err.message}`,
        durationMs: Date.now() - t0,
      };
    }
  }

  private async scrapeViaHtml(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    t0: number,
  ): Promise<ScraperResult> {
    const base = portal.baseUrl?.includes("tce.ba.gov.br") ? portal.baseUrl : TCE_BA_DEFAULT_URL;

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
        error: `TCE-BA HTTP ${resp.status}`,
        durationMs: Date.now() - t0,
      };
    }

    const html = await resp.text();
    const licitacoes = this.parseTceBaHtml(html, base);
    const filtered = this.filterByKeywords(licitacoes, keywords);

    return {
      portalId: portal.id,
      success: true,
      licitacoes: filtered,
      durationMs: Date.now() - t0,
    };
  }

  /**
   * Parseia HTML do TCE-BA.
   * Estrutura confirmada: links como /servicos/licitacoes/visualizar/pregao-eletronico-90003-2026
   * Cada link é uma licitação. O texto ao redor contém órgão, modalidade, objeto, datas.
   */
  private parseTceBaHtml(html: string, baseUrl: string): LicitacaoScrapada[] {
    const results: LicitacaoScrapada[] = [];
    const seen = new Set<string>();

    // Procurar por links de visualização de licitação
    const linkMatches = html.matchAll(/<a[^>]*href="([^"]*\/servicos\/licitacoes\/visualizar\/[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi);

    for (const match of linkMatches) {
      const href = match[1];
      const linkText = htmlDecode(match[2]);

      // Extrair ID do slug (ex: pregao-eletronico-90003-2026)
      const slugMatch = href.match(/visualizar\/(.+)$/);
      const slug = slugMatch ? slugMatch[1] : href;
      const externalId = `TCEBA-${slug}`;

      if (seen.has(externalId)) continue;
      seen.add(externalId);

      // Extrair título do slug
      const titulo = slug
        .replace(/-\d+-\d+$/, "")
        .replace(/-/g, " ")
        .replace(/^\w/, (c) => c.toUpperCase());

      // Detectar modalidade
      const modalidade = this.detectModalidade(slug);

      // Procurar contexto ao redor do link para extrair mais dados
      const linkIdx = html.indexOf(match[0]);
      const contextStart = Math.max(0, linkIdx - 800);
      const contextEnd = Math.min(html.length, linkIdx + 1500);
      const context = htmlDecode(html.substring(contextStart, contextEnd));

      // Extrair órgão
      const orgaoMatch = context.match(/órgão\/entidade[:\s]+([^\n]{3,80})/i);
      const orgaoNome = orgaoMatch ? orgaoMatch[1].trim() : "TCE/BA";

      // Extrair objeto
      const objetoMatch = context.match(/objeto[:\s]+([^\n]{10,300})/i);
      const objeto = objetoMatch ? objetoMatch[1].trim() : linkText || titulo;

      // Extrair data de publicação
      const dataPubMatch = context.match(/data\s+da\s+publica[cç][aã]o[:\s]+(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})/i);
      const dataPub = dataPubMatch ? parseBRDate(dataPubMatch[1]) : undefined;

      // Extrair data da licitação (abertura)
      const dataLicMatch = context.match(/data\s+da\s+licita[cç][aã]o[:\s]+(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})/i);
      const dataEncerramento = dataLicMatch ? parseBRDate(dataLicMatch[1]) : undefined;

      // URL completa
      const urlEdital = href.startsWith("http") ? href : `https://www.tce.ba.gov.br${href}`;

      results.push({
        portalExternalId: externalId,
        orgaoNome,
        objeto,
        modalidade,
        dataPublicacao: dataPub,
        dataEncerramentoProposta: dataEncerramento,
        urlEdital,
        urlPortal: baseUrl,
        matchedKeyword: "",
        score: calcularScore(objeto, "", undefined, dataEncerramento),
        tags: ["TCE-BA", "BA"],
      });
    }

    return results;
  }

  private detectModalidade(slug: string): string {
    const lower = slug.toLowerCase();
    if (lower.includes("pregao-eletronico")) return "Pregão - Eletrônico";
    if (lower.includes("pregao")) return "Pregão";
    if (lower.includes("concorrencia")) return "Concorrência";
    if (lower.includes("tomada")) return "Tomada de Preços";
    if (lower.includes("convite")) return "Convite";
    if (lower.includes("dispensa")) return "Dispensa de Licitação";
    if (lower.includes("inexigibilidade")) return "Inexigibilidade";
    if (lower.includes("concurso")) return "Concurso";
    return "Licitação";
  }

  private async scrapeViaWorker(portal: ScraperPortal, keywords: ScraperKeyword[], workerUrl: string, t0: number): Promise<ScraperResult> {
    const resp = await fetch(`${workerUrl}/scrape`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.SCRAPER_WORKER_SECRET ?? ""}` },
      body: JSON.stringify({ plataforma: "TCE_BA", portal, keywords }),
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

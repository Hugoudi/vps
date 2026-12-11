/**
 * lib/scrapers/generic.ts
 *
 * Scraper genérico para portais sem integração dedicada.
 *
 * Estratégia:
 * 1. Se houver worker Playwright, delega para ele.
 * 2. Sem worker, tenta busca HTTP por páginas públicas e extrai links relevantes.
 *
 * Observação: é um fallback de cobertura inicial (beta), menos preciso que scrapers dedicados.
 */

import type {
  IPortalScraper,
  ScraperPortal,
  ScraperKeyword,
  ScraperResult,
  LicitacaoScrapada,
} from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

export class GenericPortalScraper implements IPortalScraper {
  readonly plataforma: string;

  constructor(plataforma: string) {
    this.plataforma = plataforma;
  }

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
      const licitacoes = await this.scrapeViaHttp(portal, keywords);
      return {
        portalId: portal.id,
        success: true,
        licitacoes,
        durationMs: Date.now() - t0,
      };
    } catch (err: any) {
      return {
        portalId: portal.id,
        success: false,
        licitacoes: [],
        error: `Fallback HTTP falhou (${this.plataforma}): ${err.message}. Configure SCRAPER_WORKER_URL para melhorar cobertura.`,
        durationMs: Date.now() - t0,
      };
    }
  }

  private async scrapeViaWorker(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    workerUrl: string,
    t0: number,
  ): Promise<ScraperResult> {
    const resp = await fetch(`${workerUrl}/scrape`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.SCRAPER_WORKER_SECRET ?? ""}`,
      },
      body: JSON.stringify({ plataforma: this.plataforma, portal, keywords }),
      signal: AbortSignal.timeout(120_000),
    });

    if (!resp.ok) {
      const err = await resp.text();
      return {
        portalId: portal.id,
        success: false,
        licitacoes: [],
        error: err,
        durationMs: Date.now() - t0,
      };
    }

    const data = (await resp.json()) as { licitacoes: LicitacaoScrapada[] };
    return {
      portalId: portal.id,
      success: true,
      licitacoes: data.licitacoes ?? [],
      durationMs: Date.now() - t0,
    };
  }

  private async scrapeViaHttp(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
  ): Promise<LicitacaoScrapada[]> {
    const base = portal.baseUrl.replace(/\/$/, "");
    const found: LicitacaoScrapada[] = [];
    const seen = new Set<string>();
    const effectiveKeywords = getEffectiveKeywords(keywords);

    for (const kw of effectiveKeywords) {
      const pages = await this.fetchCandidatePages(base, kw.keyword);
      for (const page of pages) {
        const matches = extractLinksAndSnippets(page.html, page.url, kw.keyword);
        for (const m of matches) {
          const externalId = `${this.plataforma}:${simpleId(`${m.url}|${kw.keyword}`)}`;
          if (seen.has(externalId)) continue;
          seen.add(externalId);

          found.push({
            portalExternalId: externalId,
            orgaoNome: portal.nome,
            objeto: m.objeto,
            modalidade: inferModalidade(m.objeto),
            urlEdital: m.url,
            urlPortal: m.url,
            matchedKeyword: kw.keyword || "*",
            score: calcularScore(m.objeto, kw.keyword),
            tags: ["generic"],
          });
        }
      }
    }

    return found;
  }

  private async fetchCandidatePages(base: string, keyword: string): Promise<Array<{ url: string; html: string }>> {
    const q = encodeURIComponent(keyword);
    const candidates = [
      `${base}/licitacoes?search=${q}`,
      `${base}/licitacoes?q=${q}`,
      `${base}/licitacoes?termo=${q}`,
      `${base}/busca?search=${q}`,
      `${base}/busca?q=${q}`,
      `${base}/busca?termo=${q}`,
      `${base}/pregoes?search=${q}`,
      `${base}/pregoes?q=${q}`,
      `${base}/editais?search=${q}`,
      `${base}/editais?q=${q}`,
      // NÃO incluir `${base}` (página inicial) — só traz links de menu/footer = lixo
    ];

    const pages: Array<{ url: string; html: string }> = [];
    for (const url of candidates) {
      try {
        const resp = await fetch(url, {
          headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" },
          signal: AbortSignal.timeout(20_000),
        });
        if (!resp.ok) continue;
        const contentType = resp.headers.get("content-type") ?? "";
        if (!contentType.includes("html")) continue;
        const html = await resp.text();
        if (!html || html.length < 200) continue;
        pages.push({ url, html });
      } catch {
        // Ignora tentativas que falharem
      }
      if (pages.length >= 3) break;
    }
    return pages;
  }
}

function extractLinksAndSnippets(html: string, baseUrl: string, keyword: string): Array<{ url: string; objeto: string }> {
  const out: Array<{ url: string; objeto: string }> = [];
  const lowerKeyword = keyword.toLowerCase();

  const anchorRegex = /<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchorRegex.exec(html)) !== null) {
    const href = normalizeUrl(m[1], baseUrl);
    if (!href) continue;

    const text = stripHtml(m[2]).replace(/\s+/g, " ").trim();
    if (!text) continue;

    // Filtros anti-lixo: remove links de navegação/menu/footer
    const lowerText = text.toLowerCase();

    // 1. Texto muito longo = provavelmente container de menu, não link de licitação
    if (text.length > 150) continue;
    // 2. Palavras de navegação/rodapé
    const isNav = /pol[ií]tica de privacidade|termos? de uso|aviso legal|nossas p[aá]ginas|sobre|contato|links? [úu]teis|cadastre-se|login|entrar|home|in[ií]cio|mapa do site|acessibilidade|cookies|navegador|configurado|popups|compacta|lentid|recomenda|fale conosco/i.test(text);
    if (isNav) continue;
    // 3. Link aponta para listagem (não para licitação específica)
    const hrefPath = m[1].toLowerCase();
    const isListingPage = /^\/?(licita[cç][oõ]es|editais|preg[oõ]es|busca|compras)\/?(\?|#|$)/i.test(hrefPath);
    if (isListingPage) continue;
    // 4. Link é apenas âncora ou javascript
    if (m[1].startsWith("#") || m[1].startsWith("javascript:")) continue;

    const isProcurementLink =
      /licit|preg[aã]o|edital|dispensa|concorr|chamad/i.test(text) ||
      /licit|preg[aã]o|edital|dispensa|concorr|chamad/i.test(href);
    const hasKeyword = lowerText.includes(lowerKeyword);

    if (!(isProcurementLink || hasKeyword)) continue;

    out.push({ url: href, objeto: text.slice(0, 300) });
    if (out.length >= 50) break;
  }

  return out;
}

function stripHtml(s: string): string {
  return s.replace(/<[^>]+>/g, " ");
}

function normalizeUrl(href: string, baseUrl: string): string | null {
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return null;
  }
}

function simpleId(input: string): string {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash << 5) - hash + input.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

function inferModalidade(text: string): string | undefined {
  if (/preg[aã]o/i.test(text)) return "Pregão";
  if (/concorr/i.test(text)) return "Concorrência";
  if (/dispensa/i.test(text)) return "Dispensa";
  if (/inexig/i.test(text)) return "Inexigibilidade";
  return undefined;
}

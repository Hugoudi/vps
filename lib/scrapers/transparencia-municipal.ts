/**
 * lib/scrapers/transparencia-municipal.ts
 *
 * Scraper genérico para portais de transparência municipais que publicam
 * licitações em site próprio (não integrados ao PNCP nem às plataformas
 * conhecidas como BLL, Betha, etc.).
 *
 * Cobertura: prefeituras que usam sistemas como:
 *  - Megasoft Transparência (megasofttransparencia.com.br)
 *  - Sigmex / Sigcon
 *  - Portal da Transparência municipal direto
 *  - Sistemas IP-hosted de prefeituras
 *
 * Estratégia:
 *  1. Se houver worker (Playwright), delega para ele (renderiza JS)
 *  2. Sem worker, faz HTTP direto e procura por links/padrões de licitação
 *     usando heurísticas flexíveis (tabelas, listas, cards)
 *
 * Este scraper é um fallback de cobertura — menos preciso que scrapers
 * dedicados, mas amplia o leque de portais cobertos.
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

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

/** Padrões de URL que indicam página de licitação em portais de transparência */
const LICITACAO_URL_PATTERNS = [
  /licitacao/i,
  /licitacoes/i,
  /edital/i,
  /editais/i,
  /pregao/i,
  /concorrencia/i,
  /dispensa/i,
  /inexigibilidade/i,
  /processo/i,
  /compra/i,
  /contratacao/i,
];

/** Padrões de texto que indicam aviso/edital de licitação */
const LICITACAO_TEXT_PATTERNS = [
  /aviso\s+de\s+licit/i,
  /edital\s+de\s+(?:licit|preg)/i,
  /pregao\s+(?:eletronico|presencial)/i,
  /concorrencia\s+public/i,
  /tomada\s+de\s+prec/i,
  /dispensa\s+de\s+licit/i,
  /inexigibilidade/i,
  /modalidade:\s*(?:pregao|concorrencia|tomada|convite|dispensa)/i,
  /processo\s+(?:licitatorio|de\s+licit)/i,
  /abertura\s+(?:de\s+)?(?:proposta|sessao)/i,
];

export class TransparenciaMunicipalScraper implements IPortalScraper {
  readonly plataforma = "TRANSPARENCIA_MUN";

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
      return await this.scrapeViaHttp(portal, keywords, t0);
    } catch (err: any) {
      return {
        portalId: portal.id,
        success: false,
        licitacoes: [],
        error: `Transparência municipal scrape falhou: ${err.message}`,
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
    try {
      const resp = await fetch(`${workerUrl}/scrape`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.SCRAPER_WORKER_SECRET ?? ""}`,
        },
        body: JSON.stringify({
          plataforma: "TRANSPARENCIA_MUN",
          portal: { ...portal, baseUrl: portal.baseUrl },
          keywords: getEffectiveKeywords(keywords),
        }),
        signal: AbortSignal.timeout(25_000),
      });

      if (!resp.ok) throw new Error(`Worker HTTP ${resp.status}`);
      const data = await resp.json() as { licitacoes?: LicitacaoScrapada[] };
      return {
        portalId: portal.id,
        success: true,
        licitacoes: data.licitacoes ?? [],
        durationMs: Date.now() - t0,
      };
    } catch (err: any) {
      return this.scrapeViaHttp(portal, keywords, t0);
    }
  }

  private async scrapeViaHttp(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    t0: number,
  ): Promise<ScraperResult> {
    const url = portal.baseUrl;

    // 1. Buscar página principal de licitações do portal
    const licitacoes: LicitacaoScrapada[] = [];
    const seen = new Set<string>();

    // Tentar URLs comuns de páginas de licitação
    const possiblePaths = [
      url,
      `${url}/licitacoes`,
      `${url}/licitacao`,
      `${url}/editais`,
      `${url}/edital`,
      `${url}/transparencia/licitacoes`,
      `${url}/portal/licitacoes`,
      `${url}/site/licitacoes`,
    ];

    let foundPage = false;
    for (const pageUrl of possiblePaths) {
      if (foundPage) break;
      try {
        const resp = await fetch(pageUrl, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124",
            Accept: "text/html",
            "Accept-Language": "pt-BR,pt;q=0.9",
          },
          signal: AbortSignal.timeout(10_000),
          redirect: "follow",
        });

        if (!resp.ok) continue;
        const html = await resp.text();

        // Verificar se a página tem conteúdo de licitação
        const hasLicitacaoContent = LICITACAO_TEXT_PATTERNS.some((p) => p.test(html)) ||
          LICITACAO_URL_PATTERNS.some((p) => p.test(html));

        if (!hasLicitacaoContent) continue;

        foundPage = true;
        const extracted = this.parseTransparenciaHtml(html, portal, pageUrl);
        for (const lic of extracted) {
          if (!seen.has(lic.portalExternalId)) {
            seen.add(lic.portalExternalId);
            licitacoes.push(lic);
          }
        }
      } catch {
        // Timeout ou 404 — tenta próxima URL
      }
    }

    const filtered = this.filterByKeywords(licitacoes, keywords);

    return {
      portalId: portal.id,
      success: licitacoes.length > 0,
      licitacoes: filtered,
      error: licitacoes.length === 0 ? "Nenhuma licitação encontrada no portal de transparência." : undefined,
      durationMs: Date.now() - t0,
    };
  }

  /**
   * Parseia HTML de portal de transparência municipal.
   * Usa heurísticas flexíveis para extrair licitações de diferentes layouts.
   */
  private parseTransparenciaHtml(html: string, portal: ScraperPortal, pageUrl: string): LicitacaoScrapada[] {
    const results: LicitacaoScrapada[] = [];
    const baseDomain = this.extractDomain(pageUrl);

    // 1. Procurar por links que parecem licitação
    const linkMatches = html.matchAll(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi);

    for (const match of linkMatches) {
      const href = match[1];
      const linkText = htmlDecode(match[2]);

      // Verificar se o link parece ser de licitação
      const isLicitacaoLink = LICITACAO_URL_PATTERNS.some((p) => p.test(href)) ||
        LICITACAO_TEXT_PATTERNS.some((p) => p.test(linkText));

      if (!isLicitacaoLink) continue;
      if (linkText.length < 5) continue;

      // Construir URL completa
      const fullUrl = href.startsWith("http") ? href :
        href.startsWith("/") ? `${baseDomain}${href}` :
        `${baseDomain}/${href}`;

      // Extrair número do edital do texto ou URL
      const editalMatch = linkText.match(/(\d+\/\d{4}|PE\s*\d+|TL\s*\d+|CP\s*\d+|n[ºo°]\s*\d+)/i);
      const editalNum = editalMatch ? editalMatch[1] : `link-${results.length}`;

      // Extrair data do texto
      const dataMatch = linkText.match(/(\d{2}\/\d{2}\/\d{4})/);
      const dataPub = dataMatch ? parseBRDate(dataMatch[1]) : new Date();

      // Modalidade
      const modalidade = this.detectModalidade(linkText);

      // Órgão = nome do portal/município
      const orgaoNome = portal.nome || portal.municipio || "Órgão Municipal";

      const externalId = `MUN-${portal.uf ?? "BR"}-${editalNum.replace(/\s+/g, "")}`;

      results.push({
        portalExternalId: externalId,
        orgaoNome,
        objeto: linkText.substring(0, 300),
        modalidade,
        dataPublicacao: dataPub,
        urlEdital: fullUrl,
        urlPortal: pageUrl,
        matchedKeyword: "",
        score: calcularScore(linkText, "", undefined, undefined),
        tags: ["Transparência Municipal", portal.uf ?? "BR", portal.municipio ?? null].filter(Boolean) as string[],
      });
    }

    // 2. Procurar por linhas de tabela com dados de licitação
    const trMatches = html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
    for (const match of trMatches) {
      const tr = match[1];
      const tds = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => htmlDecode(m[1]));

      if (tds.length < 2) continue;

      // Heurística: linha com edital + objeto
      const editalMatch = tds.find((t) => /\d+\/\d{4}|n[ºo°]\s*\d+/i.test(t));
      const objetoMatch = tds.find((t) => t.length > 20 && !/\d{2}\/\d{2}\/\d{4}/.test(t));

      if (!editalMatch || !objetoMatch) continue;

      // Verificar que parece licitação
      const rowText = tds.join(" ");
      const isLicitacao = LICITACAO_TEXT_PATTERNS.some((p) => p.test(rowText)) ||
        LICITACAO_URL_PATTERNS.some((p) => p.test(rowText));

      if (!isLicitacao && tds.length < 4) continue;

      const dataMatch = tds.find((t) => /\d{2}\/\d{2}\/\d{4}/.test(t));
      const dataPub = dataMatch ? parseBRDate(dataMatch) : new Date();

      const linkMatch = tr.match(/href="([^"]*(?:edital|licitacao|detalhe|processo)[^"]*)"/i);
      const urlEdital = linkMatch ? this.resolveUrl(linkMatch[1], baseDomain) : undefined;

      const valorMatch = tds.find((t) => /R\$\s*[\d.,]+/.test(t));
      const valor = valorMatch ? parseFloat(valorMatch.match(/R\$\s*([\d.]+,\d{2})/)?.[1]?.replace(/\./g, "").replace(",", ".") ?? "0") : undefined;

      const editalNum = editalMatch.match(/\d+\/\d{4}|n[ºo°]\s*\d+/i)?.[0] ?? `row-${results.length}`;
      const externalId = `MUN-${portal.uf ?? "BR"}-${editalNum.replace(/\s+/g, "")}`;

      // Evitar duplicatas
      if (results.some((r) => r.portalExternalId === externalId)) continue;

      results.push({
        portalExternalId: externalId,
        orgaoNome: portal.nome || portal.municipio || "Órgão Municipal",
        objeto: objetoMatch,
        modalidade: this.detectModalidade(rowText),
        valorEstimado: valor && valor > 0 ? valor : undefined,
        dataPublicacao: dataPub,
        urlEdital,
        urlPortal: pageUrl,
        matchedKeyword: "",
        score: calcularScore(objetoMatch, "", valor, undefined),
        tags: ["Transparência Municipal", portal.uf ?? "BR", portal.municipio ?? null].filter(Boolean) as string[],
      });
    }

    return results.slice(0, 50); // Limitar a 50 resultados por portal
  }

  private extractDomain(url: string): string {
    try {
      const u = new URL(url);
      return `${u.protocol}//${u.host}`;
    } catch {
      return url;
    }
  }

  private resolveUrl(href: string, baseDomain: string): string {
    if (href.startsWith("http")) return href;
    if (href.startsWith("/")) return `${baseDomain}${href}`;
    return `${baseDomain}/${href}`;
  }

  private detectModalidade(text: string): string {
    const lower = text.toLowerCase();
    if (lower.includes("pregao")) return "Pregão - Eletrônico";
    if (lower.includes("concorrencia")) return "Concorrência";
    if (lower.includes("tomada de precos")) return "Tomada de Preços";
    if (lower.includes("convite")) return "Convite";
    if (lower.includes("dispensa")) return "Dispensa de Licitação";
    if (lower.includes("inexigibilidade")) return "Inexigibilidade";
    return "Licitação";
  }

  private filterByKeywords(licitacoes: LicitacaoScrapada[], keywords: ScraperKeyword[]): LicitacaoScrapada[] {
    const effective = getEffectiveKeywords(keywords);
    if (effective.length === 1 && !effective[0].keyword) return licitacoes;

    return licitacoes.filter((lic) =>
      effective.some((kw) => {
        if (!kw.keyword) return true;
        return lic.objeto.toLowerCase().includes(kw.keyword.toLowerCase());
      })
    );
  }
}

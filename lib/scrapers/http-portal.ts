/**
 * lib/scrapers/http-portal.ts
 *
 * Scraper HTTP generico para portais que expoe licitacoes via API REST ou HTML.
 * Funciona em Vercel serverless (sem browser/Playwright).
 *
 * Portais suportados: COMPRAS_MG, PROCERGS, FIORILLI, LICITA_MAIS_BRASIL
 *
 * Estrategia:
 * 1. Tenta endpoints de API REST comuns (varias convencoes)
 * 2. Fallback para HTML: extrai links de licitacoes da pagina principal
 * 3. Se houver worker Playwright, delega para ele (melhor cobertura)
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

const API_ENDPOINTS: Record<string, string[]> = {
  COMPRAS_MG: ["/api/licitacoes", "/ws/licitacoes", "/api/v1/licitacoes", "/licitacoes"],
  PROCERGS: ["/api/licitacoes", "/licitacoes/api", "/api/v1/licitacoes", "/licitacoes"],
  FIORILLI: ["/api/licitacoes", "/licitacoes", "/api/v1/licitacoes"],
  LICITA_MAIS_BRASIL: ["/api/licitacoes", "/licitacoes", "/api/v1/licitacoes"],
};

const HTML_PAGES_BY_PLATFORM: Record<string, string[]> = {
  COMPRAS_MG: ["/licitacoes", "/editais"],
  PROCERGS: ["/licitacoes", "/editais"],
  FIORILLI: ["/licitacoes", "/editais"],
  LICITA_MAIS_BRASIL: ["/licitacoes", "/editais"],
};

// NÃO incluir "/" (página inicial) — só traz links de menu/footer = lixo
const DEFAULT_HTML_PAGES = ["/licitacoes", "/editais", "/pregoes", "/busca"];

function stripHtml(s: string): string {
  return s.replace(/<[^>]+>/g, " ").replace(/&amp;/gi, "&").replace(/&nbsp;/gi, " ").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).trim();
}

function parseBRDate(s: string): Date | undefined {
  const m = s.match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  if (!m) return undefined;
  return new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4] ?? "00"}:${m[5] ?? "00"}:00`);
}

function extractValor(text: string): number | undefined {
  const m = text.match(/R?\$\s*([\d.,]+)/);
  if (!m) return undefined;
  const num = parseFloat(m[1].replace(/\./g, "").replace(",", "."));
  return isNaN(num) ? undefined : num;
}

export class HttpPortalScraper implements IPortalScraper {
  readonly plataforma: string;

  constructor(plataforma: string) {
    this.plataforma = plataforma;
  }

  async scrape(portal: ScraperPortal, keywords: ScraperKeyword[], workerUrl?: string): Promise<ScraperResult> {
    const t0 = Date.now();
    try {
      if (workerUrl) {
        return this.scrapeViaWorker(portal, keywords, workerUrl, t0);
      }
      const found = await this.scrapeViaHttp(portal, keywords);
      return { portalId: portal.id, success: true, licitacoes: found, durationMs: Date.now() - t0 };
    } catch (err: any) {
      return { portalId: portal.id, success: false, licitacoes: [], error: `${this.plataforma} scrape falhou: ${err.message}`, durationMs: Date.now() - t0 };
    }
  }

  private async scrapeViaWorker(portal: ScraperPortal, keywords: ScraperKeyword[], workerUrl: string, t0: number): Promise<ScraperResult> {
    try {
      const resp = await fetch(`${workerUrl}/scrape`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.SCRAPER_WORKER_SECRET ?? ""}` },
        body: JSON.stringify({ plataforma: this.plataforma, portal, keywords }),
        signal: AbortSignal.timeout(120_000),
      });
      if (!resp.ok) {
        const err = await resp.text();
        return { portalId: portal.id, success: false, licitacoes: [], error: err, durationMs: Date.now() - t0 };
      }
      const data = await resp.json() as { licitacoes: LicitacaoScrapada[] };
      return { portalId: portal.id, success: true, licitacoes: data.licitacoes ?? [], durationMs: Date.now() - t0 };
    } catch {
      const found = await this.scrapeViaHttp(portal, keywords);
      return { portalId: portal.id, success: true, licitacoes: found, durationMs: Date.now() - t0 };
    }
  }

  private async scrapeViaHttp(portal: ScraperPortal, keywords: ScraperKeyword[]): Promise<LicitacaoScrapada[]> {
    const base = portal.baseUrl.replace(/\/$/, "");
    const found: LicitacaoScrapada[] = [];
    const seen = new Set<string>();
    const effectiveKeywords = getEffectiveKeywords(keywords);
    const apiEndpoints = API_ENDPOINTS[this.plataforma] ?? ["/api/licitacoes", "/licitacoes"];

    // 1. Tentar APIs REST
    for (const endpoint of apiEndpoints) {
      if (found.length >= 50) break;
      try {
        const url = `${base}${endpoint}`;
        const resp = await fetch(url, {
          headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36", "Accept": "application/json, text/html" },
          signal: AbortSignal.timeout(15_000),
        });
        if (!resp.ok) continue;
        const contentType = resp.headers.get("content-type") ?? "";

        if (contentType.includes("json")) {
          const data = await resp.json();
          const items = Array.isArray(data) ? data : (data.licitacoes ?? data.data ?? data.items ?? data.result ?? []);
          for (const item of items) {
            if (found.length >= 50) break;
            const objeto = item.objeto ?? item.descricao ?? item.titulo ?? "";
            const orgao = item.orgao ?? item.orgaoNome ?? item.orgao_nome ?? portal.nome;
            const numero = item.numero ?? item.id ?? item.codigo ?? "";
            const externalId = `${this.plataforma.toLowerCase()}-${numero}-${orgao}`.replace(/\s+/g, "-").toLowerCase();
            if (seen.has(externalId)) continue;
            const kwMatch = effectiveKeywords.find(kw => kw.keyword === "" || objeto.toLowerCase().includes(kw.keyword.toLowerCase()) || orgao.toLowerCase().includes(kw.keyword.toLowerCase()));
            if (!kwMatch) continue;
            seen.add(externalId);
            const dataEnc = item.dataEncerramento ?? item.dataFim ?? item.prazo;
            found.push({
              portalExternalId: externalId,
              orgaoNome: orgao,
              objeto,
              modalidade: item.modalidade ?? item.tipo,
              valorEstimado: item.valorEstimado ? Number(item.valorEstimado) : item.valor ? Number(item.valor) : undefined,
              dataPublicacao: item.dataPublicacao ? new Date(item.dataPublicacao) : undefined,
              dataEncerramentoProposta: dataEnc ? new Date(dataEnc) : undefined,
              urlEdital: item.urlEdital ?? item.link ?? item.anexo,
              urlPortal: item.url ?? url,
              matchedKeyword: kwMatch.keyword,
              score: calcularScore(objeto, kwMatch.keyword, item.valorEstimado ? Number(item.valorEstimado) : undefined, dataEnc ? new Date(dataEnc) : undefined),
              tags: [this.plataforma.toLowerCase()],
            });
          }
          if (found.length > 0) break;
        }
      } catch { /* tenta proximo endpoint */ }
    }

    // 2. Fallback: extrair links de paginas HTML
    if (found.length === 0) {
      const htmlPages = HTML_PAGES_BY_PLATFORM[this.plataforma] ?? DEFAULT_HTML_PAGES;
      for (const page of htmlPages) {
        if (found.length >= 50) break;
        try {
          const url = `${base}${page}`;
          const resp = await fetch(url, {
            headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124", "Accept": "text/html", "Accept-Language": "pt-BR,pt;q=0.9" },
            signal: AbortSignal.timeout(15_000),
          });
          if (!resp.ok) continue;
          const contentType = resp.headers.get("content-type") ?? "";
          if (!contentType.includes("html")) continue;
          const html = await resp.text();
          if (!html || html.length < 200) continue;

          const anchorRegex = /<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
          let m: RegExpExecArray | null;
          while ((m = anchorRegex.exec(html)) !== null) {
            if (found.length >= 50) break;
            const href = m[1];
            const text = stripHtml(m[2]).replace(/\s+/g, " ").trim();
            if (!text || text.length < 10) continue;

            // Filtros anti-lixo: remove links de navegação/menu/footer
            const lowerText = text.toLowerCase();
            const lowerHref = href.toLowerCase();

            // 1. Texto muito longo = provavelmente container de menu, não link de licitação
            if (text.length > 150) continue;
            // 2. Palavras de navegação/rodapé
            const isNav = /pol[ií]tica de privacidade|termos? de uso|aviso legal|nossas p[aá]ginas|sobre|contato|links? [úu]teis|cadastre-se|login|entrar|home|in[ií]cio|mapa do site|acessibilidade|cookies|navegador|configurado|popups|compacta|lentid|recomenda|fale conosco/i.test(text);
            if (isNav) continue;
            // 3. Link aponta para listagem (não para licitação específica)
            const isListingPage = /^\/?(licita[cç][oõ]es|editais|preg[oõ]es|busca|compras)\/?(\?|#|$)/i.test(href);
            if (isListingPage) continue;
            // 4. Link é apenas âncora ou javascript
            if (href.startsWith("#") || href.startsWith("javascript:")) continue;

            const isProcurement = /licit|preg[aã]o|edital|dispensa|concorr|chamad|credenci/i.test(text) || /licit|preg|edital|dispensa/i.test(href);
            if (!isProcurement) continue;
            const kwMatch = effectiveKeywords.find(kw => kw.keyword === "" || text.toLowerCase().includes(kw.keyword.toLowerCase()));
            if (!kwMatch) continue;
            const externalId = `${this.plataforma.toLowerCase()}-${href.slice(-40)}`.replace(/\s+/g, "-").toLowerCase();
            if (seen.has(externalId)) continue;
            seen.add(externalId);
            const valor = extractValor(text);
            const dataEnc = parseBRDate(text);
            found.push({
              portalExternalId: externalId,
              orgaoNome: portal.nome,
              objeto: text.slice(0, 300),
              modalidade: /preg[aã]o/i.test(text) ? "Pregão" : /dispensa/i.test(text) ? "Dispensa" : /concorr/i.test(text) ? "Concorrência" : undefined,
              valorEstimado: valor,
              dataEncerramentoProposta: dataEnc,
              urlPortal: new URL(href, base).toString(),
              matchedKeyword: kwMatch.keyword,
              score: calcularScore(text, kwMatch.keyword, valor, dataEnc),
              tags: [this.plataforma.toLowerCase(), "html-fallback"],
            });
          }
          if (found.length > 0) break;
        } catch { /* tenta proxima pagina */ }
      }
    }

    return found;
  }
}

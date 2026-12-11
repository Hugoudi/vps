/**
 * lib/scrapers/bll.ts
 *
 * Scraper para o portal BLL Compras (bllcompras.com).
 *
 * Estratégia: GET na página pública ProcessSearchPublic que renderiza
 * 100 licitações abertas diretamente no HTML (server-side rendered).
 * Parsing via regex sem dependência de browser ou cheerio.
 * Funciona 100% em Vercel serverless.
 *
 * Endpoint confirmado: https://bllcompras.com/Process/ProcessSearchPublic?param1=0
 * Estrutura HTML confirmada: tbody#tableProcessDataBody > tr
 * Colunas: [info-btn] [orgao] [numero] [modalidade] [cidade-uf] [situacao] [publicacao] [disputa]
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

const BLL_PUBLIC_URL = "https://bllcompras.com/Process/ProcessSearchPublic?param1=0";
const BLL_BASE       = "https://bllcompras.com/Process/ProcessSearchPublic?param1=0";

function htmlDecode(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&nbsp;/gi, " ")
    .trim();
}

function parseBRDate(s: string): Date | undefined {
  const m = s.match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  if (!m) return undefined;
  return new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4] ?? "00"}:${m[5] ?? "00"}:00`);
}

function extractTdTexts(tr: string): string[] {
  return [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)]
    .map(m => htmlDecode(m[1].replace(/<[^>]+>/g, "").trim()));
}

export class BllScraper implements IPortalScraper {
  readonly plataforma = "BLL";

  async scrape(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    _workerUrl?: string,
  ): Promise<ScraperResult> {
    const t0 = Date.now();
    try {
      return await this.scrapeViaHtml(portal, keywords, t0);
    } catch (err: any) {
      return {
        portalId: portal.id,
        success: false,
        licitacoes: [],
        error: `BLL scrape falhou: ${err.message}`,
        durationMs: Date.now() - t0,
      };
    }
  }

  private async scrapeViaHtml(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    t0: number,
  ): Promise<ScraperResult> {
    // Se o portal tem baseUrl específico (ex: com codigoEntidade), usa-o
    const searchUrl = portal.baseUrl?.includes("codigoEntidade")
      ? portal.baseUrl
      : BLL_PUBLIC_URL;

    const resp = await fetch(searchUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124",
        "Accept": "text/html",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
      signal: AbortSignal.timeout(20_000),
    });

    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

    const html = await resp.text();

    // Extrai tbody de resultados
    const tbodyMatch = html.match(/id="tableProcessDataBody">([\s\S]*?)<\/tbody>/i);
    if (!tbodyMatch) throw new Error("Tabela de resultados não encontrada no HTML");

    const tbody = tbodyMatch[1];

    // Extrai cada <tr>
    const rows = [...tbody.matchAll(/<tr>([\s\S]*?)<\/tr>/gi)].map(m => m[0]);

    const found: LicitacaoScrapada[] = [];

    for (const tr of rows) {
      // Extrai href do link de detalhe
      const hrefMatch = tr.match(/href="(\/Process\/ProcessView\?param1=[^"]+)"/i);
      const urlPortal = hrefMatch ? `${BLL_BASE}${hrefMatch[1]}` : searchUrl;

      const cols = extractTdTexts(tr);
      // cols[0] = "" (botão), [1]=orgao, [2]=numero, [3]=modalidade, [4]=cidade-uf, [5]=situacao, [6]=publicacao, [7]=disputa
      if (cols.length < 6) continue;

      const orgaoNome    = cols[1] ?? "";
      const numero       = cols[2] ?? "";
      const modalidade   = cols[3] ?? "";
      const cidadeUf     = cols[4] ?? "";
      const situacao     = cols[5] ?? "";
      const dataPublStr  = cols[6] ?? "";
      const dataDispStr  = cols[7] ?? "";

      const objeto = `${modalidade} ${numero} - ${orgaoNome}`.trim();
      const dataPublicacao = parseBRDate(dataPublStr);
      const dataDisputa    = parseBRDate(dataDispStr);

      // Filtra por keyword
      const effectiveKeywords = getEffectiveKeywords(keywords);
      const kwMatch = effectiveKeywords.find(kw =>
        kw.keyword === "" ||
        orgaoNome.toLowerCase().includes(kw.keyword.toLowerCase()) ||
        objeto.toLowerCase().includes(kw.keyword.toLowerCase()) ||
        modalidade.toLowerCase().includes(kw.keyword.toLowerCase())
      );
      if (!kwMatch) continue;

      const externalId = `bll-${numero}-${orgaoNome}`.replace(/\s+/g, "-").toLowerCase();

      found.push({
        portalExternalId: externalId,
        orgaoNome: `${orgaoNome} (${cidadeUf})`,
        objeto: `${objeto} [${situacao}]`,
        modalidade,
        dataPublicacao,
        dataEncerramentoProposta: dataDisputa,
        urlPortal,
        matchedKeyword: kwMatch.keyword,
        score: calcularScore(objeto, kwMatch.keyword, undefined, dataDisputa),
        tags: dataDisputa && (dataDisputa.getTime() - Date.now()) < 3 * 86_400_000 ? ["Urgente"] : [],
      });
    }

    return {
      portalId: portal.id,
      success: true,
      licitacoes: found,
      durationMs: Date.now() - t0,
    };
  }
}

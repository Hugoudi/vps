/**
 * lib/scrapers/bnc.ts
 *
 * Scraper para o BNC - Bolsa Nacional de Compras (bnccompras.com).
 * Usa a MESMA plataforma da BLL Compras (ProcessSearchPublic).
 *
 * Endpoint confirmado: https://bnccompras.com/Process/ProcessSearchPublic?param1=0
 * Estrutura HTML: tbody#tableProcessDataBody > tr (igual ao BLL)
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

const BNC_PUBLIC_URL = "https://bnccompras.com/Process/ProcessSearchPublic?param1=0";
const BNC_BASE       = "https://bnccompras.com/Process/ProcessSearchPublic?param1=0";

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

export class BncScraper implements IPortalScraper {
  readonly plataforma = "BNC";

  async scrape(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    _workerUrl?: string,
  ): Promise<ScraperResult> {
    const t0 = Date.now();
    try {
      const searchUrl = portal.baseUrl?.includes("codigoEntidade")
        ? portal.baseUrl
        : BNC_PUBLIC_URL;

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

      const tbodyMatch = html.match(/id="tableProcessDataBody">([\s\S]*?)<\/tbody>/i);
      if (!tbodyMatch) throw new Error("Tabela de resultados não encontrada no HTML");

      const tbody = tbodyMatch[1];
      const rows = [...tbody.matchAll(/<tr>([\s\S]*?)<\/tr>/gi)].map(m => m[0]);

      const found: LicitacaoScrapada[] = [];
      const effectiveKeywords = getEffectiveKeywords(keywords);

      for (const tr of rows) {
        const hrefMatch = tr.match(/href="(\/Process\/ProcessView\?param1=[^"]+)"/i);
        const urlPortal = hrefMatch ? `${BNC_BASE}${hrefMatch[1]}` : searchUrl;

        const cols = extractTdTexts(tr);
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

        const kwMatch = effectiveKeywords.find(kw =>
          kw.keyword === "" ||
          orgaoNome.toLowerCase().includes(kw.keyword.toLowerCase()) ||
          objeto.toLowerCase().includes(kw.keyword.toLowerCase()) ||
          modalidade.toLowerCase().includes(kw.keyword.toLowerCase())
        );
        if (!kwMatch) continue;

        const externalId = `bnc-${numero}-${orgaoNome}`.replace(/\s+/g, "-").toLowerCase();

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
    } catch (err: any) {
      return {
        portalId: portal.id,
        success: false,
        licitacoes: [],
        error: `BNC scrape falhou: ${err.message}`,
        durationMs: Date.now() - t0,
      };
    }
  }
}

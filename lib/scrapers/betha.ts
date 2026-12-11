/**
 * lib/scrapers/betha.ts
 *
 * Scraper para portais municipais Betha (e-gov.betha.com.br).
 * ~600 municípios com padrão de URL: {municipio}.e-gov.betha.com.br
 *
 * O Betha usa JSF (JavaServer Faces) com estado de sessão — requer Playwright.
 * Este módulo envia a tarefa ao scraper-worker e normaliza o resultado.
 *
 * URL de editais públicos: https://{municipio}.e-gov.betha.com.br/compras01-view/edital.faces
 * Parâmetros de busca: ?modalidade=5&palavrasChave=X
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

interface BethaEdital {
  id?: string | number;
  numero?: string;
  objeto?: string;
  modalidade?: string;
  entidade?: string;
  dataPublicacao?: string;
  dataEncerramento?: string;
  valor?: number;
  linkEdital?: string;
}

export class BethaScraper implements IPortalScraper {
  readonly plataforma = "BETHA";

  async scrape(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    workerUrl?: string,
  ): Promise<ScraperResult> {
    const t0 = Date.now();

    // Betha JSF requer browser — sempre delegar ao worker se disponível
    if (workerUrl) {
      const resp = await fetch(`${workerUrl}/scrape`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.SCRAPER_WORKER_SECRET ?? ""}`,
        },
        body: JSON.stringify({ plataforma: "BETHA", portal, keywords }),
        signal: AbortSignal.timeout(180_000), // JSF pode ser lento
      });

      if (!resp.ok) {
        const err = await resp.text();
        return { portalId: portal.id, success: false, licitacoes: [], error: err, durationMs: Date.now() - t0 };
      }

      const data = await resp.json() as { licitacoes: LicitacaoScrapada[] };
      return { portalId: portal.id, success: true, licitacoes: data.licitacoes ?? [], durationMs: Date.now() - t0 };
    }

    // Tentativa via fetch (raramente funciona para JSF)
    try {
      const base = portal.baseUrl.replace(/\/$/, "");
      const found: LicitacaoScrapada[] = [];

      const effectiveKeywords = getEffectiveKeywords(keywords);
      for (const kw of effectiveKeywords) {
        // Betha expõe uma lista de editais via URL pública (depende da versão do portal)
        const url = `${base}/compras01-view/edital.faces?palavrasChave=${encodeURIComponent(kw.keyword)}`;
        const resp = await fetch(url, {
          headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" },
          signal: AbortSignal.timeout(20_000),
        });

        if (!resp.ok) continue;

        const html = await resp.text();

        // Parser simples de HTML para extrair editais da tabela
        const rows = html.match(/<tr[^>]*class="[^"]*linha[^"]*"[^>]*>([\s\S]*?)<\/tr>/gi) ?? [];

        for (const row of rows) {
          const cols = row.match(/<td[^>]*>([\s\S]*?)<\/td>/gi) ?? [];
          const texts = cols.map((c) => c.replace(/<[^>]+>/g, "").trim());

          const objeto = texts[1] ?? texts[0] ?? "";
          if (kw.keyword !== "" && !objeto.toLowerCase().includes(kw.keyword.toLowerCase())) continue;

          const linkMatch = row.match(/href="([^"]*edital[^"]*)"/) ?? row.match(/href="([^"]+)"/);
          const linkEdital = linkMatch ? new URL(linkMatch[1], base).href : undefined;

          found.push({
            portalExternalId: linkEdital ?? objeto.slice(0, 40),
            orgaoNome: portal.nome,
            objeto,
            modalidade: texts[0],
            urlEdital: linkEdital,
            urlPortal: linkEdital ?? url,
            matchedKeyword: kw.keyword || "*",
            score: calcularScore(objeto, kw.keyword),
          });
        }
      }

      return { portalId: portal.id, success: true, licitacoes: found, durationMs: Date.now() - t0 };
    } catch (err: any) {
      return {
        portalId: portal.id,
        success: false,
        licitacoes: [],
        error: `Betha HTTP scrape falhou: ${err.message}. Configure SCRAPER_WORKER_URL.`,
        durationMs: Date.now() - t0,
      };
    }
  }
}

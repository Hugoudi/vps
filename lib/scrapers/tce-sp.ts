/**
 * lib/scrapers/tce-sp.ts
 *
 * Scraper para o portal TCE-SP (e-Negócios Públicos / bnc.org.br).
 * O TCE-SP opera o portal e-Negócios Públicos para municípios paulistas.
 *
 * Endpoint público: https://www.bec.sp.gov.br/sicaf_contratante/aspx/SICAF_BECTrans.aspx
 * API de consulta pública: GET /app/api/v1/editais?q=...
 *
 * Fallback: scraping HTML da página de pesquisa pública.
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

export class TceSPScraper implements IPortalScraper {
  readonly plataforma = "TCE_SP";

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
      return await this.scrapeViaApi(portal, keywords, t0);
    } catch (err: any) {
      return {
        portalId: portal.id,
        success: false,
        licitacoes: [],
        error: `TCE-SP scrape falhou: ${err.message}`,
        durationMs: Date.now() - t0,
      };
    }
  }

  private async scrapeViaApi(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    t0: number,
  ): Promise<ScraperResult> {
    const base = portal.baseUrl.replace(/\/$/, "");
    const found: LicitacaoScrapada[] = [];
    const seen = new Set<string>();

    const effectiveKeywords = getEffectiveKeywords(keywords);
    for (const kw of effectiveKeywords) {
      const endpoints = [
        // e-Negócios Públicos TCE-SP
        `${base}/negociospublicos/pesquisa?descricao=${encodeURIComponent(kw.keyword)}&situacao=A`,
        `${base}/api/v1/licitacoes?q=${encodeURIComponent(kw.keyword)}&status=aberto`,
        `${base}/api/editais?descricao=${encodeURIComponent(kw.keyword)}&situacao=EM_ANDAMENTO`,
        // BEC-SP (Bolsa Eletrônica de Compras SP)
        `https://www.bec.sp.gov.br/app/api/v1/editais?q=${encodeURIComponent(kw.keyword)}&status=A`,
      ];

      for (const url of endpoints) {
        try {
          const resp = await fetch(url, {
            headers: {
              Accept: "application/json, text/html",
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            },
            signal: AbortSignal.timeout(12_000),
          });

          if (!resp.ok) continue;

          const contentType = resp.headers.get("content-type") ?? "";
          if (!contentType.includes("json")) continue;

          const data = await resp.json().catch(() => null);
          if (!data) continue;

          const lista = Array.isArray(data)
            ? data
            : (data.data ?? data.licitacoes ?? data.editais ?? data.items ?? []);

          if (!Array.isArray(lista) || lista.length === 0) continue;

          for (const lic of lista) {
            const objeto = lic.objeto ?? lic.descricao ?? lic.objetoContratacao ?? "";
            if (!objeto) continue;

            const externalId = String(lic.id ?? lic.numeroEdital ?? lic.numeroProcesso ?? `tcesp-${objeto.slice(0, 20)}`);
            if (seen.has(externalId)) continue;
            seen.add(externalId);

            const dataEnc = lic.dataEncerramento
              ? new Date(lic.dataEncerramento)
              : lic.dataAbertura
              ? new Date(lic.dataAbertura)
              : undefined;

            found.push({
              portalExternalId: externalId,
              orgaoNome: lic.orgao ?? lic.entidade ?? lic.nomeOrgao ?? portal.nome,
              objeto,
              modalidade: lic.modalidade ?? lic.nomeModalidade,
              valorEstimado: lic.valorEstimado ?? lic.valorTotal,
              dataPublicacao: lic.dataPublicacao ? new Date(lic.dataPublicacao) : undefined,
              dataEncerramentoProposta: dataEnc,
              urlEdital: lic.urlEdital ?? lic.linkEdital ?? undefined,
              urlPortal: lic.urlPortal ?? lic.linkSistema ?? `${base}/licitacao/${lic.id}`,
              matchedKeyword: kw.keyword || "*",
              score: calcularScore(objeto, kw.keyword, lic.valorEstimado, dataEnc),
              tags: [],
            });
          }

          break;
        } catch {
          continue;
        }
      }
    }

    return { portalId: portal.id, success: true, licitacoes: found, durationMs: Date.now() - t0 };
  }

  private async scrapeViaWorker(portal: ScraperPortal, keywords: ScraperKeyword[], workerUrl: string, t0: number): Promise<ScraperResult> {
    const resp = await fetch(`${workerUrl}/scrape`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.SCRAPER_WORKER_SECRET ?? ""}` },
      body: JSON.stringify({ plataforma: "TCE_SP", portal, keywords }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!resp.ok) {
      return { portalId: portal.id, success: false, licitacoes: [], error: await resp.text(), durationMs: Date.now() - t0 };
    }
    const data = (await resp.json()) as { licitacoes: LicitacaoScrapada[] };
    return { portalId: portal.id, success: true, licitacoes: data.licitacoes ?? [], durationMs: Date.now() - t0 };
  }
}

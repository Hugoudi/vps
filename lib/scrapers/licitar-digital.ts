/**
 * lib/scrapers/licitar-digital.ts
 *
 * Scraper para o portal Licitar Digital (licitardigital.com.br).
 * ~400 portais municipais em vários estados.
 *
 * Estratégia: API REST pública JSON.
 * Endpoint: GET /api/licitacoes/publico?descricao=X&status=A&pagina=1
 *
 * Sem autenticação necessária para buscas públicas.
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

interface LicitarDigitalItem {
  id?: number | string;
  numeroLicitacao?: string;
  descricao?: string;
  objeto?: string;
  orgao?: string;
  entidade?: string;
  nomeEntidade?: string;
  modalidade?: string;
  nomeModalidade?: string;
  valorEstimado?: number;
  valorTotal?: number;
  dataPublicacao?: string;
  dataAbertura?: string;
  dataEncerramento?: string;
  dataEncerramentoPropostas?: string;
  linkEdital?: string;
  urlEdital?: string;
  situacao?: string;
  status?: string;
}

export class LicitarDigitalScraper implements IPortalScraper {
  readonly plataforma = "LICITAR_DIGITAL";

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
        error: `Licitar Digital scrape falhou: ${err.message}`,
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
      // Tenta os endpoints conhecidos do Licitar Digital
      const endpoints = [
        `${base}/api/licitacoes/publico?descricao=${encodeURIComponent(kw.keyword)}&status=A&pagina=1&tamanhoPagina=50`,
        `${base}/api/licitacao/publico?descricao=${encodeURIComponent(kw.keyword)}&situacao=A&pagina=1`,
        `${base}/api/v1/licitacoes?q=${encodeURIComponent(kw.keyword)}&status=aberto&page=1&pageSize=50`,
      ];

      for (const url of endpoints) {
        try {
          const resp = await fetch(url, {
            headers: {
              Accept: "application/json",
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            },
            signal: AbortSignal.timeout(12_000),
          });

          if (!resp.ok) continue;

          const contentType = resp.headers.get("content-type") ?? "";
          if (!contentType.includes("json")) continue;

          const data = await resp.json().catch(() => null);
          if (!data) continue;

          const lista: LicitarDigitalItem[] = Array.isArray(data)
            ? data
            : (data.data ?? data.licitacoes ?? data.items ?? data.result ?? []);

          if (!Array.isArray(lista) || lista.length === 0) continue;

          for (const lic of lista) {
            const objeto = lic.objeto ?? lic.descricao ?? "";
            if (!objeto) continue;

            const externalId = String(lic.id ?? lic.numeroLicitacao ?? `${base}-${objeto.slice(0, 20)}`);
            if (seen.has(externalId)) continue;
            seen.add(externalId);

            const dataEnc = lic.dataEncerramentoPropostas
              ? new Date(lic.dataEncerramentoPropostas)
              : lic.dataEncerramento
              ? new Date(lic.dataEncerramento)
              : lic.dataAbertura
              ? new Date(lic.dataAbertura)
              : undefined;

            found.push({
              portalExternalId: externalId,
              orgaoNome: lic.nomeEntidade ?? lic.entidade ?? lic.orgao ?? portal.nome,
              objeto,
              modalidade: lic.nomeModalidade ?? lic.modalidade,
              valorEstimado: lic.valorEstimado ?? lic.valorTotal,
              dataPublicacao: lic.dataPublicacao ? new Date(lic.dataPublicacao) : undefined,
              dataEncerramentoProposta: dataEnc,
              urlEdital: lic.urlEdital ?? lic.linkEdital ?? undefined,
              urlPortal: lic.linkEdital ?? `${base}/licitacao/${lic.id}`,
              matchedKeyword: kw.keyword || "*",
              score: calcularScore(objeto, kw.keyword, lic.valorEstimado, dataEnc),
              tags: dataEnc && (dataEnc.getTime() - Date.now()) < 3 * 86_400_000 ? ["Urgente"] : [],
            });
          }

          // Endpoint respondeu OK — não tenta os demais
          break;
        } catch {
          continue;
        }
      }
    }

    return {
      portalId: portal.id,
      success: true,
      licitacoes: found,
      durationMs: Date.now() - t0,
    };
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
      body: JSON.stringify({ plataforma: "LICITAR_DIGITAL", portal, keywords }),
      signal: AbortSignal.timeout(120_000),
    });

    if (!resp.ok) {
      const err = await resp.text();
      return { portalId: portal.id, success: false, licitacoes: [], error: err, durationMs: Date.now() - t0 };
    }

    const data = (await resp.json()) as { licitacoes: LicitacaoScrapada[] };
    return { portalId: portal.id, success: true, licitacoes: data.licitacoes ?? [], durationMs: Date.now() - t0 };
  }
}

/**
 * lib/scrapers/comprasnet.ts
 *
 * Scraper para o ComprasNet Federal (comprasnet.gov.br).
 * Governo federal + autarquias.
 *
 * Estratégia: API de dados abertos do ComprasNet.
 * Endpoint: GET /api/v1/compras?termo=X&status=A
 *
 * Também usa o endpoint público de pesquisa de licitações:
 * GET /consultas/rest/licitacao/ListarItensEdital?filtro=X
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

interface ComprasNetItem {
  idLicitacao?: string | number;
  codigoUasg?: string;
  nomeUasg?: string;
  numeroEdital?: string;
  objeto?: string;
  descricao?: string;
  modalidade?: string;
  nomeModalidade?: string;
  valorEstimado?: number;
  dataPublicacao?: string;
  dataAbertura?: string;
  dataEncerramento?: string;
  linkEdital?: string;
  linkSistema?: string;
  situacao?: string;
  status?: string;
}

export class ComprasNetScraper implements IPortalScraper {
  readonly plataforma = "COMPRASNET";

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
        error: `ComprasNet scrape falhou: ${err.message}`,
        durationMs: Date.now() - t0,
      };
    }
  }

  private async scrapeViaApi(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    t0: number,
  ): Promise<ScraperResult> {
    const found: LicitacaoScrapada[] = [];
    const seen = new Set<string>();

    const effectiveKeywords = getEffectiveKeywords(keywords);
    for (const kw of effectiveKeywords) {
      // Endpoints conhecidos do ComprasNet / dados abertos
      const endpoints = [
        // API de dados abertos — PNCP já cobre o federal, mas ComprasNet tem dados próprios
        `https://comprasnet.gov.br/livre/pregao/ata/ata_list.asp?prgcod=&txtcod=&objeto=${encodeURIComponent(kw.keyword)}`,
        // API REST do ComprasNet (documentada parcialmente)
        `https://comprasnet.gov.br/ConsultaLicitacoes/download/download_licitacao_completo.asp?coduasg=&modprg=&numedl=&objeto=${encodeURIComponent(kw.keyword)}&datainicio=&datafim=&tipo=P`,
        // Endpoint alternativo de pesquisa pública
        `https://www.comprasnet.gov.br/ConsultaLicitacoes/ConsLicitacao_Filtro.asp?txtDescricao=${encodeURIComponent(kw.keyword)}&lstSituacao=A`,
      ];

      // Tenta o portal configurado primeiro (pode ser instância customizada)
      if (portal.baseUrl && !portal.baseUrl.includes("comprasnet.gov.br")) {
        endpoints.unshift(
          `${portal.baseUrl.replace(/\/$/, "")}/api/licitacoes?q=${encodeURIComponent(kw.keyword)}&status=A`,
        );
      }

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

          if (contentType.includes("json")) {
            const data = await resp.json().catch(() => null);
            if (!data) continue;

            const lista: ComprasNetItem[] = Array.isArray(data)
              ? data
              : (data.data ?? data.licitacoes ?? data.items ?? []);

            for (const lic of lista) {
              const objeto = lic.objeto ?? lic.descricao ?? "";
              if (!objeto) continue;

              const externalId = String(lic.idLicitacao ?? lic.numeroEdital ?? `comprasnet-${objeto.slice(0, 20)}`);
              if (seen.has(externalId)) continue;
              seen.add(externalId);

              const dataEnc = lic.dataEncerramento
                ? new Date(lic.dataEncerramento)
                : lic.dataAbertura
                ? new Date(lic.dataAbertura)
                : undefined;

              found.push({
                portalExternalId: externalId,
                orgaoNome: lic.nomeUasg ?? portal.nome,
                objeto,
                modalidade: lic.nomeModalidade ?? lic.modalidade,
                valorEstimado: lic.valorEstimado,
                dataPublicacao: lic.dataPublicacao ? new Date(lic.dataPublicacao) : undefined,
                dataEncerramentoProposta: dataEnc,
                urlEdital: lic.linkEdital ?? undefined,
                urlPortal: lic.linkSistema ?? `https://comprasnet.gov.br/ConsultaLicitacoes/ConsLicitacao_Detalhe.asp?id=${lic.idLicitacao}`,
                matchedKeyword: kw.keyword || "*",
                score: calcularScore(objeto, kw.keyword, lic.valorEstimado, dataEnc),
                tags: [],
              });
            }

            if (found.length > 0) break;
          }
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
      body: JSON.stringify({ plataforma: "COMPRASNET", portal, keywords }),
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

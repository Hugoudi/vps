/**
 * lib/scrapers/licitacoes-e.ts
 *
 * Scraper para o Licitações-e do Banco do Brasil (licitacoes-e.serpro.gov.br).
 * Portal operado pelo SERPRO para o Banco do Brasil e instituições conveniadas.
 *
 * API pública de consulta:
 * GET https://licitacoes-e.serpro.gov.br/api/edital/listarEditaisAtivos
 *
 * Alternativa: endpoint de dados abertos
 * GET https://www.gov.br/servidor/pt-br/acesso-a-informacao/dados-abertos
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

interface LicitacoesEItem {
  codigoEdital?: string | number;
  numeroEdital?: string;
  descricao?: string;
  objeto?: string;
  nomeUasg?: string;
  codigoUasg?: string;
  modalidade?: string;
  valorEstimado?: number;
  dataPublicacao?: string;
  dataAbertura?: string;
  dataEncerramentoRecebimento?: string;
  situacao?: string;
  status?: string;
}

export class LicitacoesEScraper implements IPortalScraper {
  readonly plataforma = "LICITACOES_E";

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
        error: `Licitações-e scrape falhou: ${err.message}`,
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

    // Primeiro carrega a lista de editais ativos (sem filtro — API pública)
    let editaisAtivos: LicitacoesEItem[] = [];
    const baseEndpoints = [
      // URL nova (sem serpro.gov.br — dominio antigo nao resolve mais)
      "https://www.licitacoes-e.com.br/api/edital/listarEditaisAtivos",
      "https://www.licitacoes-e.com.br/api/v1/editais?situacao=A&pagina=1&tamanhoPagina=100",
      `${portal.baseUrl.replace(/\/$/, "")}/api/edital/listarEditaisAtivos`,
    ];

    for (const url of baseEndpoints) {
      try {
        const resp = await fetch(url, {
          headers: {
            Accept: "application/json",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          },
          signal: AbortSignal.timeout(15_000),
        });

        if (!resp.ok) continue;
        const contentType = resp.headers.get("content-type") ?? "";
        if (!contentType.includes("json")) continue;

        const data = await resp.json().catch(() => null);
        if (!data) continue;

        editaisAtivos = Array.isArray(data)
          ? data
          : (data.data ?? data.editais ?? data.items ?? data.licitacoes ?? []);

        if (editaisAtivos.length > 0) break;
      } catch {
        continue;
      }
    }

    // Filtra localmente por keyword
    const effectiveKeywords = getEffectiveKeywords(keywords);
    for (const kw of effectiveKeywords) {
      const kwNorm = kw.keyword.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

      for (const lic of editaisAtivos) {
        const objeto = lic.objeto ?? lic.descricao ?? "";
        if (!objeto) continue;

        const objNorm = objeto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        if (kw.keyword !== "" && !objNorm.includes(kwNorm)) continue;

        const externalId = String(lic.codigoEdital ?? lic.numeroEdital ?? `lice-${objeto.slice(0, 20)}`);
        if (seen.has(externalId)) continue;
        seen.add(externalId);

        const dataEnc = lic.dataEncerramentoRecebimento
          ? new Date(lic.dataEncerramentoRecebimento)
          : lic.dataAbertura
          ? new Date(lic.dataAbertura)
          : undefined;

        found.push({
          portalExternalId: externalId,
          orgaoNome: lic.nomeUasg ?? portal.nome,
          objeto,
          modalidade: lic.modalidade,
          valorEstimado: lic.valorEstimado,
          dataPublicacao: lic.dataPublicacao ? new Date(lic.dataPublicacao) : undefined,
          dataEncerramentoProposta: dataEnc,
          urlEdital: undefined,
          urlPortal: `https://licitacoes-e.serpro.gov.br/aop/pages/AOPE_ExibirEdital.jf?idEdital=${lic.codigoEdital}`,
          matchedKeyword: kw.keyword || "*",
          score: calcularScore(objeto, kw.keyword, lic.valorEstimado, dataEnc),
          tags: [],
        });
      }
    }

    return { portalId: portal.id, success: true, licitacoes: found, durationMs: Date.now() - t0 };
  }

  private async scrapeViaWorker(portal: ScraperPortal, keywords: ScraperKeyword[], workerUrl: string, t0: number): Promise<ScraperResult> {
    const resp = await fetch(`${workerUrl}/scrape`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.SCRAPER_WORKER_SECRET ?? ""}` },
      body: JSON.stringify({ plataforma: "LICITACOES_E", portal, keywords }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!resp.ok) {
      return { portalId: portal.id, success: false, licitacoes: [], error: await resp.text(), durationMs: Date.now() - t0 };
    }
    const data = (await resp.json()) as { licitacoes: LicitacaoScrapada[] };
    return { portalId: portal.id, success: true, licitacoes: data.licitacoes ?? [], durationMs: Date.now() - t0 };
  }
}

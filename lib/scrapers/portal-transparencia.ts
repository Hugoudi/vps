/**
 * lib/scrapers/portal-transparencia.ts
 *
 * Scraper para o Portal da Transparência (portaldatransparencia.gov.br).
 * API REST oficial: https://api.portaldatransparencia.gov.br
 *
 * Endpoints usados:
 * - /despesas/empenhos: empenhos de órgãos federais
 * - /despesas/contratos: contratos federais
 * - /licitacoes: licitações federais
 *
 * Requer chave de API gratuita:
 * - Header: chave-api-dados: <sua-chave>
 * - Obter em: https://portaldatransparencia.gov.br/api-de-dados/cadastrar-email
 *
 * Sem chave, retorna erro 401.
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

const API_BASE = "https://api.portaldatransparencia.gov.br/api-de-dados";

function parseDate(value: string): Date | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  return isNaN(d.getTime()) ? undefined : d;
}

function parseBRDate(s: string): Date | undefined {
  const m = s.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return undefined;
  return new Date(`${m[3]}-${m[2]}-${m[1]}T00:00:00-03:00`);
}

export class PortalTransparenciaScraper implements IPortalScraper {
  readonly plataforma = "PORTAL_TRANSPARENCIA";

  async scrape(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    workerUrl?: string,
  ): Promise<ScraperResult> {
    const t0 = Date.now();
    const apiKey = process.env.PORTAL_TRANSPARENCIA_API_KEY;

    if (!apiKey) {
      return {
        portalId: portal.id,
        success: false,
        licitacoes: [],
        error: "PORTAL_TRANSPARENCIA_API_KEY não configurada. Obter em https://portaldatransparencia.gov.br/api-de-dados/cadastrar-email",
        durationMs: Date.now() - t0,
      };
    }

    try {
      const licitacoes = await this.fetchLicitacoes(apiKey, portal);
      const empenhos = await this.fetchEmpenhos(apiKey, portal);
      const contratos = await this.fetchContratos(apiKey, portal);

      const all = [...licitacoes, ...empenhos, ...contratos];
      const filtered = this.filterByKeywords(all, keywords);

      return {
        portalId: portal.id,
        success: true,
        licitacoes: filtered,
        durationMs: Date.now() - t0,
      };
    } catch (err: any) {
      return {
        portalId: portal.id,
        success: false,
        licitacoes: [],
        error: `Portal Transparência: ${err.message}`,
        durationMs: Date.now() - t0,
      };
    }
  }

  /** Busca licitações do Portal da Transparência */
  private async fetchLicitacoes(apiKey: string, portal: ScraperPortal): Promise<LicitacaoScrapada[]> {
    const results: LicitacaoScrapada[] = [];
    const params = new URLSearchParams({
      pagina: "1",
      tamanhoPagina: "50",
    });

    if (portal.uf) params.set("uf", portal.uf);

    const url = `${API_BASE}/licitacoes?${params}`;

    try {
      const resp = await fetch(url, {
        headers: {
          "chave-api-dados": apiKey,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(15_000),
      });

      if (!resp.ok) {
        console.warn(`[portal-transparencia] licitacoes HTTP ${resp.status}`);
        return [];
      }

      const data = (await resp.json()) as any[];
      if (!Array.isArray(data)) return [];

      for (const item of data) {
        const externalId = `PT-LIC-${item.idLicitacao || item.codigoLicitacao || Math.random()}`;
        results.push({
          portalExternalId: externalId,
          orgaoNome: item.orgao || item.unidadeGestora || "Órgão federal",
          objeto: item.objeto || item.descricaoObjeto || "Licitação federal",
          modalidade: item.modalidadeLicitacao || item.especieLicitacao || "Licitação",
          valorEstimado: item.valorLicitacao ? Number(item.valorLicitacao) : undefined,
          dataPublicacao: item.dataPublicacao ? parseDate(item.dataPublicacao) : undefined,
          dataEncerramentoProposta: item.dataAberturaProposta ? parseDate(item.dataAberturaProposta) : undefined,
          urlEdital: item.linkEdital || undefined,
          urlPortal: "https://portaldatransparencia.gov.br",
          matchedKeyword: "",
          score: calcularScore(item.objeto || "", "", undefined, item.dataAberturaProposta ? parseDate(item.dataAberturaProposta) : undefined),
          tags: ["PORTAL_TRANSPARENCIA", portal.uf || "BR"],
        });
      }
    } catch (err: any) {
      console.warn(`[portal-transparencia] Erro licitacoes: ${err.message}`);
    }

    return results;
  }

  /** Busca empenhos do Portal da Transparência */
  private async fetchEmpenhos(apiKey: string, portal: ScraperPortal): Promise<LicitacaoScrapada[]> {
    const results: LicitacaoScrapada[] = [];
    const params = new URLSearchParams({
      pagina: "1",
      tamanhoPagina: "50",
    });

    if (portal.uf) params.set("uf", portal.uf);

    const url = `${API_BASE}/despesas/empenhos?${params}`;

    try {
      const resp = await fetch(url, {
        headers: {
          "chave-api-dados": apiKey,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(15_000),
      });

      if (!resp.ok) {
        console.warn(`[portal-transparencia] empenhos HTTP ${resp.status}`);
        return [];
      }

      const data = (await resp.json()) as any[];
      if (!Array.isArray(data)) return [];

      for (const item of data) {
        const externalId = `PT-EMP-${item.codigoEmpenho || item.id}`;
        results.push({
          portalExternalId: externalId,
          orgaoNome: item.orgao || item.unidadeGestora || "Órgão federal",
          objeto: item.historico || item.descricao || "Empenho federal",
          modalidade: "Empenho",
          valorEstimado: item.valorEmpenho ? Number(item.valorEmpenho) : undefined,
          dataPublicacao: item.dataEmpenho ? parseBRDate(item.dataEmpenho) : undefined,
          urlPortal: "https://portaldatransparencia.gov.br",
          matchedKeyword: "",
          score: calcularScore(item.historico || item.descricao || "", "", undefined, undefined),
          tags: ["PORTAL_TRANSPARENCIA", "EMPENHO", portal.uf || "BR"],
        });
      }
    } catch (err: any) {
      console.warn(`[portal-transparencia] Erro empenhos: ${err.message}`);
    }

    return results;
  }

  /** Busca contratos do Portal da Transparência */
  private async fetchContratos(apiKey: string, portal: ScraperPortal): Promise<LicitacaoScrapada[]> {
    const results: LicitacaoScrapada[] = [];
    const params = new URLSearchParams({
      pagina: "1",
      tamanhoPagina: "50",
    });

    if (portal.uf) params.set("uf", portal.uf);

    const url = `${API_BASE}/despesas/contratos?${params}`;

    try {
      const resp = await fetch(url, {
        headers: {
          "chave-api-dados": apiKey,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(15_000),
      });

      if (!resp.ok) {
        console.warn(`[portal-transparencia] contratos HTTP ${resp.status}`);
        return [];
      }

      const data = (await resp.json()) as any[];
      if (!Array.isArray(data)) return [];

      for (const item of data) {
        const externalId = `PT-CTR-${item.idContrato || item.numeroContrato || Math.random()}`;
        results.push({
          portalExternalId: externalId,
          orgaoNome: item.orgao || item.unidadeGestora || "Órgão federal",
          objeto: item.objeto || item.descricaoObjeto || "Contrato federal",
          modalidade: "Contrato",
          valorEstimado: item.valorInicialContrato ? Number(item.valorInicialContrato) : undefined,
          dataPublicacao: item.dataPublicacaoContrato ? parseBRDate(item.dataPublicacaoContrato) : undefined,
          dataEncerramentoProposta: item.dataFimVigencia ? parseBRDate(item.dataFimVigencia) : undefined,
          urlEdital: item.linkContrato || undefined,
          urlPortal: "https://portaldatransparencia.gov.br",
          matchedKeyword: "",
          score: calcularScore(item.objeto || item.descricaoObjeto || "", "", undefined, item.dataFimVigencia ? parseBRDate(item.dataFimVigencia) : undefined),
          tags: ["PORTAL_TRANSPARENCIA", "CONTRATO", portal.uf || "BR"],
        });
      }
    } catch (err: any) {
      console.warn(`[portal-transparencia] Erro contratos: ${err.message}`);
    }

    return results;
  }

  private filterByKeywords(licitacoes: LicitacaoScrapada[], keywords: ScraperKeyword[]): LicitacaoScrapada[] {
    const effective = getEffectiveKeywords(keywords);
    if (effective.length === 1 && !effective[0].keyword) return licitacoes;
    return licitacoes.filter((lic) =>
      effective.some((kw) => !kw.keyword || lic.objeto.toLowerCase().includes(kw.keyword.toLowerCase())),
    );
  }
}

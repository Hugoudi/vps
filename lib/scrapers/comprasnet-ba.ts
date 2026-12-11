/**
 * lib/scrapers/comprasnet-ba.ts
 *
 * Scraper para o Comprasnet Bahia (comprasnet3.ba.gov.br).
 * Portal de licitações do Estado da Bahia — opera separado do PNCP.
 *
 * Estratégia: scraping HTML da página pública de licitações abertas.
 * O portal renderiza server-side (ASP.NET) com tabela de editais.
 *
 * URL confirmada: https://comprasnet3.ba.gov.br/Portal/Licitacoes
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

const COMPRASNET_BA_URL = "https://www.comprasnet.ba.gov.br";
const COMPRASNET_BA_EDITAIS_URL = "https://comprasnet3.ba.gov.br/Licitacao/FormularioConsultaEdital.asp";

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

export class ComprasnetBAScraper implements IPortalScraper {
  readonly plataforma = "COMPRASNET_BA";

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
        error: `Comprasnet BA scrape falhou: ${err.message}`,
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
          plataforma: "COMPRASNET_BA",
          portal: { ...portal, baseUrl: portal.baseUrl || COMPRASNET_BA_URL },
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
      // Fallback para HTTP
      return this.scrapeViaHttp(portal, keywords, t0);
    }
  }

  private async scrapeViaHttp(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    t0: number,
  ): Promise<ScraperResult> {
    const url = portal.baseUrl?.includes("comprasnet") ? portal.baseUrl : COMPRASNET_BA_URL;

    // O Comprasnet BA tem certificado SSL inválido — ignorar em ambiente de scraping
    const resp = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124",
        Accept: "text/html",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
      signal: AbortSignal.timeout(15_000),
      // @ts-ignore — Node 20+ supports this
      rejectUnauthorized: false,
    });

    if (!resp.ok) {
      return {
        portalId: portal.id,
        success: false,
        licitacoes: [],
        error: `Comprasnet BA HTTP ${resp.status}`,
        durationMs: Date.now() - t0,
      };
    }

    const html = await resp.text();
    const licitacoes = this.parseComprasnetBaHtml(html, portal);
    const filtered = this.filterByKeywords(licitacoes, keywords);

    return {
      portalId: portal.id,
      success: true,
      licitacoes: filtered,
      durationMs: Date.now() - t0,
    };
  }

  /**
   * Parseia HTML do Comprasnet BA.
   * Estrutura típica: tabela com colunas [órgão, edital, modalidade, objeto, data_pub, data_abertura, situação]
   */
  private parseComprasnetBaHtml(html: string, portal: ScraperPortal): LicitacaoScrapada[] {
    const results: LicitacaoScrapada[] = [];
    const seen = new Set<string>();

    // Procurar por linhas de tabela (<tr>) que contenham dados de licitação
    const trMatches = html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);

    for (const match of trMatches) {
      const tr = match[1];
      // Extrair células
      const tds = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => htmlDecode(m[1]));

      if (tds.length < 3) continue;

      // Heurística: a linha deve ter pelo menos órgão, edital/número, e objeto
      // Procurar por padrão de número de edital (ex: "001/2026", "PE 001/2026")
      const editalMatch = tds.find((t) => /\d+\/\d{4}|PE\s*\d+|TL\s*\d+|CP\s*\d+/i.test(t));
      if (!editalMatch) continue;

      // Procurar por data (DD/MM/YYYY)
      const dataMatch = tds.find((t) => /\d{2}\/\d{2}\/\d{4}/.test(t));
      if (!dataMatch) continue;

      // O objeto geralmente é a célula com mais texto
      const objeto = tds.reduce((longest, current) =>
        current.length > longest.length ? current : longest, "");

      if (objeto.length < 10) continue;

      // Órgão geralmente é a primeira célula
      const orgaoNome = tds[0] || "Órgão BA";

      // Modalidade
      const modalidade = tds.find((t) =>
        /pregao|concorrencia|tomada|convite|dispensa|inexig/i.test(t)
      ) || "Licitação";

      // Datas
      const dataPub = parseBRDate(dataMatch);
      const dataEncMatch = tds.find((t) =>
        /abertura|encerramento|entrega|recebimento/i.test(t) && /\d{2}\/\d{2}\/\d{4}/.test(t)
      );
      const dataEncerramento = dataEncMatch ? parseBRDate(dataEncMatch) : undefined;

      // Link do edital
      const linkMatch = tr.match(/href="([^"]*(?:edital|detalhe|licitacao)[^"]*)"/i);
      const urlEdital = linkMatch ? linkMatch[1].startsWith("http") ? linkMatch[1] : `https://comprasnet3.ba.gov.br${linkMatch[1]}` : undefined;

      // Valor estimado
      const valorMatch = tds.find((t) => /R\$\s*[\d.,]+/.test(t));
      const valor = valorMatch ? parseFloat(valorMatch.match(/R\$\s*([\d.]+,\d{2})/)?.[1]?.replace(/\./g, "").replace(",", ".") ?? "0") : undefined;

      const externalId = `BA-${editalMatch.replace(/\s+/g, "")}`;

      if (seen.has(externalId)) continue;
      seen.add(externalId);

      results.push({
        portalExternalId: externalId,
        orgaoNome,
        objeto,
        modalidade,
        valorEstimado: valor && valor > 0 ? valor : undefined,
        dataPublicacao: dataPub,
        dataEncerramentoProposta: dataEncerramento,
        urlEdital,
        urlPortal: portal.baseUrl || COMPRASNET_BA_URL,
        matchedKeyword: "",
        score: calcularScore(objeto, "", valor, dataEncerramento),
        tags: ["Comprasnet BA", "BA"],
      });
    }

    return results;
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

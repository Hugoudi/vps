/**
 * lib/scrapers/licitanet.ts
 *
 * Scraper para o portal Licitanet (licitanet.com.br).
 * ~250 portais municipais.
 *
 * O Licitanet usa API REST com autenticação por cookie de sessão.
 * Sem Playwright não é possível obter o cookie — delega ao worker.
 *
 * Endpoints conhecidos (por engenharia reversa):
 *   GET /api/licitacao/lista-publica?descricao=X&pagina=1&quantidade=50
 *   ou
 *   POST /api/licitacao/busca com body JSON
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

interface LicitanetLicitacao {
  id?: number | string;
  numero?: string;
  descricao?: string;
  objeto?: string;
  entidade?: string;
  orgao?: string;
  modalidade?: string;
  valorEstimado?: number;
  dataAbertura?: string;
  dataEncerramento?: string;
  linkEdital?: string;
}

export class LicitanetScraper implements IPortalScraper {
  readonly plataforma = "LICITANET";

  async scrape(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    workerUrl?: string,
  ): Promise<ScraperResult> {
    const t0 = Date.now();

    // Licitanet bloqueia requests sem browser — sempre delegar ao worker
    if (workerUrl) {
      const resp = await fetch(`${workerUrl}/scrape`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.SCRAPER_WORKER_SECRET ?? ""}`,
        },
        body: JSON.stringify({ plataforma: "LICITANET", portal, keywords }),
        signal: AbortSignal.timeout(120_000),
      });

      if (!resp.ok) {
        const err = await resp.text();
        return { portalId: portal.id, success: false, licitacoes: [], error: err, durationMs: Date.now() - t0 };
      }

      const data = await resp.json() as { licitacoes: LicitacaoScrapada[] };
      return { portalId: portal.id, success: true, licitacoes: data.licitacoes ?? [], durationMs: Date.now() - t0 };
    }

    // Tentativa HTTP (pode ser bloqueada)
    try {
      const base = portal.baseUrl.replace(/\/$/, "");
      const found: LicitacaoScrapada[] = [];

      const effectiveKeywords = getEffectiveKeywords(keywords);
      for (const kw of effectiveKeywords) {
        const url = `${base}/api/licitacao/lista-publica?descricao=${encodeURIComponent(kw.keyword)}&pagina=1&quantidade=50`;
        const resp = await fetch(url, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(15_000),
        });

        if (!resp.ok) continue;

        const text = await resp.text();
        if (!text.trim().startsWith("{") && !text.trim().startsWith("[")) continue;

        const data = JSON.parse(text);
        const lista: LicitanetLicitacao[] = Array.isArray(data) ? data : (data.items ?? data.data ?? []);

        for (const lic of lista) {
          const objeto = lic.objeto ?? lic.descricao ?? "";
          if (kw.keyword !== "" && !objeto.toLowerCase().includes(kw.keyword.toLowerCase())) continue;

          const dataEnc = lic.dataEncerramento ? new Date(lic.dataEncerramento) : undefined;
          const externalId = String(lic.id ?? lic.numero ?? objeto.slice(0, 30));

          found.push({
            portalExternalId: externalId,
            orgaoNome: lic.orgao ?? lic.entidade ?? portal.nome,
            objeto,
            modalidade: lic.modalidade,
            valorEstimado: lic.valorEstimado,
            dataPublicacao: lic.dataAbertura ? new Date(lic.dataAbertura) : undefined,
            dataEncerramentoProposta: dataEnc,
            urlEdital: lic.linkEdital ?? undefined,
            urlPortal: `${base}/licitacao/${lic.id}`,
            matchedKeyword: kw.keyword || "*",
            score: calcularScore(objeto, kw.keyword, lic.valorEstimado, dataEnc),
          });
        }
      }

      return { portalId: portal.id, success: true, licitacoes: found, durationMs: Date.now() - t0 };
    } catch (err: any) {
      return {
        portalId: portal.id,
        success: false,
        licitacoes: [],
        error: `Licitanet HTTP scrape bloqueado: ${err.message}. Configure SCRAPER_WORKER_URL.`,
        durationMs: Date.now() - t0,
      };
    }
  }
}

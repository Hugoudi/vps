/**
 * lib/scrapers/portal-compras.ts
 *
 * Scraper para o Portal de Compras Públicas (portaldecompraspublicas.com.br).
 * Plataforma nacional com milhares de prefeituras/consórcios.
 *
 * Estratégia: a listagem /processos é server-rendered (Next.js SSR) e embute
 * os cards de processo no payload RSC (self.__next_f.push). Extraímos os cards
 * direto do HTML — sem worker, sem browser.
 *
 * Card: Nº do Processo, status, objeto (line-clamp-8), Abertura das Propostas,
 * Modalidade, Comprador + href /processos/{uf}/{orgao-slug}/{processo-slug}.
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

const BASE_DEFAULT = "https://www.portaldecompraspublicas.com.br";
const MAX_PAGINAS = 4; // ~12 processos/página → ~48 por execução
const FETCH_DELAY_MS = 600;
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

/** "26/02/2027 às 09:00" → Date */
function parseAbertura(s: string): Date | undefined {
  const m = s.match(/(\d{2})\/(\d{2})\/(\d{4})[^\d]*(\d{2}):(\d{2})/);
  if (!m) {
    const d = s.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    return d ? new Date(`${d[3]}-${d[2]}-${d[1]}T00:00:00`) : undefined;
  }
  return new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00`);
}

/** Extrai o valor de um campo rotulado do payload RSC: "Label"," ... "children":"VALOR" (ultima ocorrencia do chunk = o proprio card) */
function campo(chunk: string, label: string): string {
  const re = new RegExp(`${label}[^}]{0,200}?children":"([^"]{1,300})"`, "g");
  let v = "";
  for (const m of chunk.matchAll(re)) v = m[1];
  return v.trim();
}

interface Card {
  slug: string;
  uf: string;
  href: string;
  numero: string;
  status: string;
  objeto: string;
  aberturaTxt: string;
  modalidade: string;
  comprador: string;
}

/**
 * Cada card termina com um link "Acessar processo" cujo href é
 * /processos/{uf}/{orgao}/{slug}. O conteúdo do card precede o link —
 * fatiamos o documento pelos hrefs e extraímos os campos de cada fatia.
 */
function extrairCards(html: string): Card[] {
  const doc = html.replace(/\\"/g, '"').replace(/\\n/g, " ");
  const hrefRe = /href":"(\/processos\/[a-z]{2}\/[a-z0-9-]+\/[a-z0-9-]+)"/g;
  const cards: Card[] = [];
  let m: RegExpExecArray | null;
  let prevEnd = 0;
  const vistos = new Set<string>();

  while ((m = hrefRe.exec(doc))) {
    // o card termina no proprio link "Acessar processo" — o conteudo fica
    // entre o href do card anterior e o href deste card
    const chunk = doc.slice(prevEnd, m.index);
    prevEnd = m.index + m[0].length;
    const href = m[1];
    const parts = href.split("/"); // ["", "processos", uf, org, slug]
    const uf = parts[2] ?? "";
    const slug = parts[4] ?? "";
    if (!slug || vistos.has(slug)) continue;

    const objeto = campo(chunk, "line-clamp-8[^\"]*\",\"");
    if (!objeto) continue; // não é card de processo

    vistos.add(slug);
    cards.push({
      slug,
      uf: uf.toUpperCase(),
      href,
      numero: campo(chunk, 'Nº do Processo","'),
      status: campo(chunk, 'title":"').replace(/children.*/, ""),
      objeto,
      aberturaTxt: campo(chunk, 'Abertura das Propostas","'),
      modalidade: campo(chunk, 'Modalidade","'),
      comprador: campo(chunk, 'Comprador","'),
    });
  }
  return cards;
}

async function fetchHtml(url: string): Promise<string> {
  const resp = await fetch(url, {
    headers: {
      "User-Agent": UA,
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "pt-BR,pt;q=0.9",
    },
    signal: AbortSignal.timeout(25_000),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status} em ${url}`);
  return resp.text();
}

export class PortalComprasScraper implements IPortalScraper {
  readonly plataforma = "PORTAL_COMPRAS";

  async scrape(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    _workerUrl?: string,
  ): Promise<ScraperResult> {
    const t0 = Date.now();
    const base = (portal.baseUrl || BASE_DEFAULT).replace(/\/+$/, "");
    const effectiveKeywords = getEffectiveKeywords(keywords);
    const found: LicitacaoScrapada[] = [];
    const vistos = new Set<string>();

    try {
      for (const kw of effectiveKeywords) {
        const kwNorm = norm(kw.keyword);
        for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
          const html = await fetchHtml(`${base}/processos?pagina=${pagina}`);
          const cards = extrairCards(html);
          if (!cards.length) break;

          for (const c of cards) {
            if (vistos.has(c.slug)) continue;
            const hay = norm(`${c.objeto} ${c.comprador} ${c.modalidade}`);
            if (kwNorm && !hay.includes(kwNorm)) continue;
            vistos.add(c.slug);

            const encerramento = parseAbertura(c.aberturaTxt);
            found.push({
              portalExternalId: `pcp-${c.slug}`,
              orgaoNome: c.comprador || portal.nome,
              objeto: `${c.objeto} [${c.status || "aberto"}]`.trim(),
              modalidade: c.modalidade || undefined,
              dataEncerramentoProposta: encerramento,
              urlEdital: `${base}${c.href}`,
              urlPortal: `${base}${c.href}`,
              matchedKeyword: kw.keyword || "*",
              score: calcularScore(c.objeto, kw.keyword, undefined, encerramento),
              tags: [
                c.uf,
                encerramento && encerramento.getTime() - Date.now() < 3 * 86_400_000 ? "Urgente" : "",
              ].filter(Boolean),
            });
          }

          await sleep(FETCH_DELAY_MS);
        }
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
        licitacoes: found,
        error: `PortalCompras scrape falhou: ${err.message}`,
        durationMs: Date.now() - t0,
      };
    }
  }
}

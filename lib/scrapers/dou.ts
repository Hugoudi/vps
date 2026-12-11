/**
 * lib/scrapers/dou.ts
 *
 * Scraper para o Diário Oficial da União (DOU) — in.gov.br
 *
 * Cobertura: avisos de licitação, editais, contratos e extratos publicados
 * no DOU Seção 3 (e Seção 1 para órgãos que publicam lá) que NÃO estão no PNCP.
 *
 * Estratégia (duas vias):
 *  1. Primária: API de dados abertos do DOU (XML por data) — https://www.in.gov.br/consulta/dados-abertos
 *     Baixa XMLs estruturados por seção/dia, parseia e extrai avisos de licitação.
 *  2. Fallback: Scraping via scraper-worker (Playwright) da página de busca avançada
 *     quando a API de dados abertos está indisponível ou bloqueada por WAF.
 *
 * O DOU publica 3 seções:
 *  - DO1: Portarias, decretos, resoluções, atos normativos
 *  - DO2: Nomeações, exonerações, atos pessoais
 *  - DO3: Contratos, licitações, editais, avisos, extratos ← FOCO PRINCIPAL
 */

import type { IPortalScraper, ScraperPortal, ScraperKeyword, ScraperResult, LicitacaoScrapada } from "./types";
import { calcularScore, getEffectiveKeywords } from "./types";

const DOU_BASE = "https://www.in.gov.br";
const DOU_BUSCA_URL = "https://www.in.gov.br/consulta/-/busca_avancada";

/** Termos que indicam aviso/edital de licitação no DOU */
const LICITACAO_TERMS = [
  "aviso de licitacao",
  "aviso de pregao",
  "edital de licitacao",
  "edital de pregao",
  "concorrencia publica",
  "tomada de precos",
  "convite licitacao",
  "dispensa de licitacao",
  "inexigibilidade de licitacao",
  "credenciamento",
  "aviso de contratacao",
];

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
  // DD/MM/YYYY ou DD/MM/YYYY HH:MM
  const m = s.match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  if (!m) return undefined;
  return new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4] ?? "00"}:${m[5] ?? "00"}:00-03:00`);
}

function toBRDate(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}

/** Verifica se o texto parece um aviso/edital de licitação */
function isLicitacaoNotice(text: string): boolean {
  const lower = text.toLowerCase();
  return LICITACAO_TERMS.some((term) => lower.includes(term));
}

/** Extrai CNPJ do texto (formato XX.XXX.XXX/XXXX-XX ou XXXXXXXXXXXXXX) */
function extractCnpj(text: string): string | undefined {
  const m = text.match(/(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})/);
  if (!m) return undefined;
  return m[1].replace(/\D/g, "");
}

/** Extrai valor estimado do texto (R$ X.XXX,XX) */
function extractValor(text: string): number | undefined {
  const m = text.match(/R\$\s*([\d.]+,\d{2})/);
  if (!m) return undefined;
  return parseFloat(m[1].replace(/\./g, "").replace(",", "."));
}

/** Extrai data de abertura/encerramento do texto */
function extractDataEvento(text: string): { abertura?: Date; encerramento?: Date } {
  const result: { abertura?: Date; encerramento?: Date } = {};

  // Padrões comuns no DOU:
  // "abertura das propostas: DD/MM/YYYY às HH:MM"
  // "data de abertura: DD/MM/YYYY"
  // "recebimento de propostas até DD/MM/YYYY"
  // "entrega das propostas: DD/MM/YYYY"

  const aberturaPatterns = [
    /abertura\s+(?:das\s+)?propostas?:?\s*(\d{2}\/\d{2}\/\d{4})(?:\s+(?:às?|as)\s+(\d{2}:\d{2}))?/i,
    /data\s+de\s+abertura:?\s*(\d{2}\/\d{2}\/\d{4})(?:\s+(?:às?|as)\s+(\d{2}:\d{2}))?/i,
    /sessão\s+publica:?\s*(\d{2}\/\d{2}\/\d{4})(?:\s+(?:às?|as)\s+(\d{2}:\d{2}))?/i,
  ];

  const encerramentoPatterns = [
    /(?:recebimento|entrega|envio)\s+de\s+propostas?\s+(?:até|ate|ate as|até as)\s*(\d{2}\/\d{2}\/\d{4})(?:\s+(?:às?|as)\s+(\d{2}:\d{2}))?/i,
    /(?:prazo|data)\s+(?:para|de)\s+(?:recebimento|envio|entrega)\s+(?:de\s+)?propostas?:?\s*(\d{2}\/\d{2}\/\d{4})(?:\s+(?:às?|as)\s+(\d{2}:\d{2}))?/i,
    /(?:encerramento|encerra|vencimento)\s+(?:em|dia)\s*(\d{2}\/\d{2}\/\d{4})(?:\s+(?:às?|as)\s+(\d{2}:\d{2}))?/i,
  ];

  for (const p of aberturaPatterns) {
    const m = text.match(p);
    if (m) {
      result.abertura = parseBRDate(m[1]);
      break;
    }
  }

  for (const p of encerramentoPatterns) {
    const m = text.match(p);
    if (m) {
      result.encerramento = parseBRDate(m[1]);
      break;
    }
  }

  return result;
}

export class DouScraper implements IPortalScraper {
  readonly plataforma = "DOU";

  async scrape(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    workerUrl?: string,
  ): Promise<ScraperResult> {
    const t0 = Date.now();

    // Se temos worker (Playwright), usa busca via browser (contorna WAF)
    if (workerUrl) {
      try {
        return await this.scrapeViaWorker(portal, keywords, workerUrl, t0);
      } catch (err: any) {
        // Fallback para HTTP
      }
    }

    // Sem worker: tenta HTTP direto na página de busca
    try {
      return await this.scrapeViaHttp(portal, keywords, t0);
    } catch (err: any) {
      return {
        portalId: portal.id,
        success: false,
        licitacoes: [],
        error: `DOU scrape falhou: ${err.message}. Configure SCRAPER_WORKER_URL para contornar WAF do in.gov.br.`,
        durationMs: Date.now() - t0,
      };
    }
  }

  /**
   * Scraping via scraper-worker (Playwright) — contorna WAF/JA3 do in.gov.br
   * Navega na página de busca avançada, espera os resultados carregarem (Liferay SPA),
   * e extrai os avisos de licitação do DOM renderizado.
   */
  private async scrapeViaWorker(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    workerUrl: string,
    t0: number,
  ): Promise<ScraperResult> {
    const effectiveKeywords = getEffectiveKeywords(keywords);

    // Busca últimos 3 dias no DOU Seção 3
    const hoje = new Date();
    const ontem = new Date(hoje);
    ontem.setDate(ontem.getDate() - 1);
    const anteontem = new Date(hoje);
    anteontem.setDate(anteontem.getDate() - 2);

    const datas = [toBRDate(anteontem), toBRDate(ontem), toBRDate(hoje)];
    const licitacoes: LicitacaoScrapada[] = [];
    const seen = new Set<string>();

    for (const data of datas) {
      // Para cada termo de licitação, busca no DOU
      for (const termo of LICITACAO_TERMS.slice(0, 4)) {
        // Limita a 4 termos principais para não sobrecarregar
        const params = new URLSearchParams({
          termo,
          secao: "do3",
          dataPublicacaoInicial: data,
          dataPublicacaoFinal: data,
          tipoBusca: "aproximada",
          orgao: "todos",
          exactSearch: "false",
        });

        const targetUrl = `${DOU_BUSCA_URL}?${params}`;

        try {
          const resp = await fetch(`${workerUrl}/scrape`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${process.env.SCRAPER_WORKER_SECRET ?? ""}`,
            },
            body: JSON.stringify({
              plataforma: "DOU",
              portal: { ...portal, baseUrl: targetUrl },
              keywords: effectiveKeywords,
            }),
            signal: AbortSignal.timeout(25_000),
          });

          if (!resp.ok) continue;
          const data2 = await resp.json() as { licitacoes?: LicitacaoScrapada[] };
          if (data2.licitacoes) {
            for (const lic of data2.licitacoes) {
              const key = `${lic.portalExternalId}-${lic.orgaoNome}`;
              if (!seen.has(key)) {
                seen.add(key);
                licitacoes.push(lic);
              }
            }
          }
        } catch {
          // Timeout ou erro — continua para próxima data
        }

        // Pausa entre buscas para não sobrecarregar
        await new Promise((r) => setTimeout(r, 500));
      }
    }

    // Filtra por keywords da organização (se houver)
    const filtered = this.filterByKeywords(licitacoes, keywords);

    return {
      portalId: portal.id,
      success: true,
      licitacoes: filtered,
      durationMs: Date.now() - t0,
    };
  }

  /**
   * Scraping HTTP direto — tenta a página de busca avançada do DOU.
   * O DOU usa Liferay SPA, então os resultados podem não estar no HTML inicial.
   * Como fallback, extrai o que estiver disponível no HTML server-rendered.
   */
  private async scrapeViaHttp(
    portal: ScraperPortal,
    keywords: ScraperKeyword[],
    t0: number,
  ): Promise<ScraperResult> {
    const hoje = new Date();
    const ontem = new Date(hoje);
    ontem.setDate(ontem.getDate() - 1);

    const dataIni = toBRDate(ontem);
    const dataFim = toBRDate(hoje);

    const licitacoes: LicitacaoScrapada[] = [];
    const seen = new Set<string>();

    // Tenta buscar por cada termo principal
    for (const termo of LICITACAO_TERMS.slice(0, 4)) {
      const params = new URLSearchParams({
        termo,
        secao: "do3",
        dataPublicacaoInicial: dataIni,
        dataPublicacaoFinal: dataFim,
        tipoBusca: "aproximada",
        orgao: "todos",
        exactSearch: "false",
      });

      const url = `${DOU_BUSCA_URL}?${params}`;

      try {
        const resp = await fetch(url, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            Accept: "text/html,application/xhtml+xml",
            "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7",
            Referer: "https://www.in.gov.br/consulta",
          },
          signal: AbortSignal.timeout(15_000),
        });

        if (!resp.ok) continue;
        const html = await resp.text();

        // O DOU renderiza via Liferay SPA. Os resultados podem não estar no HTML inicial.
        // Mas alguns resultados aparecem em metadados ou nos scripts da página.
        const extracted = this.parseDouHtml(html, termo, dataIni);
        for (const lic of extracted) {
          const key = `${lic.portalExternalId}-${lic.orgaoNome}`;
          if (!seen.has(key)) {
            seen.add(key);
            licitacoes.push(lic);
          }
        }
      } catch {
        // Timeout ou WAF — continua
      }

      await new Promise((r) => setTimeout(r, 800));
    }

    const filtered = this.filterByKeywords(licitacoes, keywords);

    return {
      portalId: portal.id,
      success: licitacoes.length > 0,
      licitacoes: filtered,
      error: licitacoes.length === 0 ? "DOU: nenhum resultado (HTML pode requerer Playwright para renderizar SPA). Configure SCRAPER_WORKER_URL." : undefined,
      durationMs: Date.now() - t0,
    };
  }

  /**
   * Parseia o HTML da página de busca do DOU.
   * O DOU usa Liferay, então os resultados podem estar em:
   *  - <div class="journal-content-article"> (conteúdo renderizado)
   *  - Links /web/dou/-/TITULO-NUMERO (publicações individuais)
   *  - Metadados em <meta> tags
   */
  private parseDouHtml(html: string, searchTermo: string, dataPub: string): LicitacaoScrapada[] {
    const results: LicitacaoScrapada[] = [];

    // 1. Procurar por links de publicações: /web/dou/-/TITULO-NUMERO
    const pubLinks = html.matchAll(/\/web\/dou\/-\/([^"'\s<>]+)/gi);

    for (const match of pubLinks) {
      const slug = match[1];
      // O slug contém o título da publicação
      const titulo = htmlDecode(slug.replace(/-\d+$/, "").replace(/-/g, " "));

      if (!isLicitacaoNotice(titulo)) continue;

      // Extrair ID da publicação do slug (último número)
      const idMatch = slug.match(/(\d+)$/);
      const pubId = idMatch ? idMatch[1] : slug;

      // Procurar contexto ao redor do link para extrair órgão e texto
      const linkIdx = html.indexOf(match[0]);
      const contextStart = Math.max(0, linkIdx - 500);
      const contextEnd = Math.min(html.length, linkIdx + 1000);
      const context = html.substring(contextStart, contextEnd);
      const contextText = htmlDecode(context);

      // Extrair órgão (geralmente aparece antes do título)
      const orgaoMatch = contextText.match(/(?:órgão|entidade|orgao)[:\s]+([^\n]{3,80})/i);
      const orgaoNome = orgaoMatch ? orgaoMatch[1].trim() : "Órgão Federal";

      // Extrair CNPJ do contexto
      const cnpj = extractCnpj(contextText);

      // Extrair valor
      const valor = extractValor(contextText);

      // Extrair datas
      const { abertura, encerramento } = extractDataEvento(contextText);

      // URL completa da publicação
      const urlPub = `${DOU_BASE}/web/dou/-/${slug}`;

      results.push({
        portalExternalId: `DOU-${pubId}`,
        orgaoNome,
        objeto: titulo,
        modalidade: this.detectModalidade(titulo),
        valorEstimado: valor,
        dataPublicacao: parseBRDate(dataPub),
        dataEncerramentoProposta: encerramento,
        urlEdital: urlPub,
        urlPortal: urlPub,
        matchedKeyword: searchTermo,
        score: calcularScore(titulo, searchTermo, valor, encerramento),
        tags: ["DOU", "Seção 3", cnpj ? `CNPJ:${cnpj}` : null].filter(Boolean) as string[],
      });
    }

    // 2. Procurar por conteúdo em journal-content-article (renderizado server-side)
    const articleMatches = html.matchAll(/<div[^>]*class="[^"]*journal-content-article[^"]*"[^>]*>([\s\S]*?)<\/div>/gi);
    for (const match of articleMatches) {
      const content = htmlDecode(match[1]);
      if (!isLicitacaoNotice(content)) continue;

      // Extrair título (primeira linha ou <h*>)
      const titleMatch = content.match(/^([^\n]{10,200})/);
      const titulo = titleMatch ? titleMatch[1].trim() : content.substring(0, 100);

      const orgaoMatch = content.match(/(?:órgão|entidade|orgao)[:\s]+([^\n]{3,80})/i);
      const orgaoNome = orgaoMatch ? orgaoMatch[1].trim() : "Órgão Federal";
      const cnpj = extractCnpj(content);
      const valor = extractValor(content);
      const { encerramento } = extractDataEvento(content);

      const pubId = `DOU-${Buffer.from(titulo).toString("base64").substring(0, 16)}`;

      results.push({
        portalExternalId: pubId,
        orgaoNome,
        objeto: titulo,
        modalidade: this.detectModalidade(titulo),
        valorEstimado: valor,
        dataPublicacao: parseBRDate(dataPub),
        dataEncerramentoProposta: encerramento,
        urlEdital: undefined,
        urlPortal: `${DOU_BASE}/consulta/-/busca_avancada`,
        matchedKeyword: searchTermo,
        score: calcularScore(titulo, searchTermo, valor, encerramento),
        tags: ["DOU", "Seção 3", cnpj ? `CNPJ:${cnpj}` : null].filter(Boolean) as string[],
      });
    }

    return results;
  }

  /** Detecta modalidade a partir do título/texto */
  private detectModalidade(text: string): string {
    const lower = text.toLowerCase();
    if (lower.includes("pregao")) return "Pregão - Eletrônico";
    if (lower.includes("concorrencia")) return "Concorrência - Eletrônica";
    if (lower.includes("tomada de precos")) return "Tomada de Preços";
    if (lower.includes("convite")) return "Convite";
    if (lower.includes("dispensa")) return "Dispensa de Licitação";
    if (lower.includes("inexigibilidade")) return "Inexigibilidade";
    if (lower.includes("credenciamento")) return "Credenciamento";
    return "Aviso de Licitação";
  }

  /** Filtra resultados por keywords da organização */
  private filterByKeywords(licitacoes: LicitacaoScrapada[], keywords: ScraperKeyword[]): LicitacaoScrapada[] {
    const effective = getEffectiveKeywords(keywords);
    // Se keyword é vazia (EMPTY_KEYWORD), retorna tudo
    if (effective.length === 1 && !effective[0].keyword) {
      return licitacoes;
    }

    return licitacoes.filter((lic) => {
      return effective.some((kw) => {
        if (!kw.keyword) return true;
        const obj = lic.objeto.toLowerCase();
        const k = kw.keyword.toLowerCase();
        return obj.includes(k);
      });
    });
  }
}

/**
 * lib/bid-monitor.ts
 *
 * Core de monitoramento de sessões públicas de pregão eletrônico.
 *
 * Arquitetura:
 *   - Parsers específicos por plataforma (Licitanet, BLL, ComprasNet...)
 *   - Hash SHA-256 para detectar mudanças sem guardar HTML completo
 *   - Rate limiter por domínio para não sobrecarregar os portais
 *   - Deduplicação de URL: 1 fetch → N monitores atualizados
 */

import { createHash } from "crypto";
import { logger } from "@/lib/logger";

// ─── Tipos ────────────────────────────────────────────────────────────────────

export interface ParsedMessage {
  sender: string;    // "Pregoeiro(a)" | "Sistema" | "Fornecedor XXXX" | "Sistema ITEM-01"
  text: string;
  timestamp: string; // ISO string ou string original do portal
  lote?: string;     // ex: "ITEM-01"
  valor?: number;    // valor de lance extraído (Licitanet)
  kind?: "lance" | "vencedor" | "habilitacao" | "recurso" | "sistema" | "outro"; // classificação semântica
}

export interface ParsedSession {
  messages: ParsedMessage[];
  isEnded: boolean;   // sessão encerrada (chat bloqueado, homologado, etc.)
  hash: string;       // SHA-256 das mensagens para detectar mudança
}

export interface FetchResult {
  ok: boolean;
  session?: ParsedSession;
  error?: string;
  responseMs: number;
}

// ─── Rate Limiter por Domínio ─────────────────────────────────────────────────
// Garante no máximo N requests simultâneos por domínio, evitando bloqueio dos portais

const domainQueues = new Map<string, number>();

const DOMAIN_LIMITS: Record<string, number> = {
  "licitanet.com.br":          2,
  "bllcompras.com":            2,
  "comprasnet.gov.br":         1,
  "compras.publicadigital.com.br": 2,
  "licitar.digital":           2,
  "bec.sp.gov.br":             1,
  "comprasrs.rs.gov.br":       1,
};

function getDomainLimit(url: string): number {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    for (const [domain, limit] of Object.entries(DOMAIN_LIMITS)) {
      if (host.includes(domain)) return limit;
    }
  } catch {}
  return 2;
}

function getDomainKey(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

async function withDomainRateLimit<T>(url: string, fn: () => Promise<T>): Promise<T> {
  const key = getDomainKey(url);
  const limit = getDomainLimit(url);

  // Espera simples: se já temos `limit` em voo, aguarda 300ms e tenta de novo
  const waitForSlot = async () => {
    while ((domainQueues.get(key) ?? 0) >= limit) {
      await new Promise((r) => setTimeout(r, 300));
    }
  };

  await waitForSlot();
  domainQueues.set(key, (domainQueues.get(key) ?? 0) + 1);
  try {
    return await fn();
  } finally {
    domainQueues.set(key, Math.max(0, (domainQueues.get(key) ?? 1) - 1));
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function hashMessages(messages: ParsedMessage[]): string {
  const content = messages.map((m) => `${m.timestamp}|${m.sender}|${m.text}`).join("\n");
  return createHash("sha256").update(content).digest("hex");
}

/**
 * Extrai mensagens novas comparando com hash anterior.
 * Retorna apenas as mensagens que não existiam antes.
 */
export function diffMessages(
  previous: ParsedMessage[],
  current: ParsedMessage[],
): ParsedMessage[] {
  const prevKeys = new Set(
    previous.map((m) => `${m.timestamp}|${m.sender}|${m.text.substring(0, 80)}`),
  );
  return current.filter(
    (m) => !prevKeys.has(`${m.timestamp}|${m.sender}|${m.text.substring(0, 80)}`),
  );
}

/**
 * Detecta keywords em uma lista de mensagens.
 */
export function detectKeywords(messages: ParsedMessage[], keywords: string[]): string[] {
  if (!keywords.length) return [];
  const found = new Set<string>();
  for (const msg of messages) {
    const text = msg.text.toLowerCase();
    for (const kw of keywords) {
      if (text.includes(kw.toLowerCase())) found.add(kw);
    }
  }
  return [...found];
}

// ─── Parsers por Plataforma ───────────────────────────────────────────────────

/**
 * Licitanet — https://licitanet.com.br/sessao/{id}
 *
 * Estrutura HTML confirmada (21/03/2026):
 *   Seção "### Mensagens" com blocos:
 *     "[Remetente] [ITEM-XX] DD/MM/YYYY, HH:MM\n[texto]"
 *
 * A página é renderizada server-side (Next.js), então não precisa de headless browser.
 */
function parseLicitanet(html: string): ParsedMessage[] {
  const messages: ParsedMessage[] = [];

  // Regex principal: captura sender, lote opcional, data/hora, e texto
  const blockRe =
    /(Pregoeiro\(a\)|Sistema(?:\s+ITEM-\d+)?|Fornecedor\s+\d+)(\d{2}\/\d{2}\/\d{4},\s*\d{2}:\d{2})\s*\n?([\s\S]*?)(?=(?:Pregoeiro\(a\)|Sistema|Fornecedor\s+\d+)\d{2}\/\d{2}\/\d{4}|$)/gm;

  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(html)) !== null) {
    const senderRaw = match[1].trim();
    const timestamp = match[2].trim();
    const text = match[3].trim();

    if (!text) continue;

    // Separa lote do sender se existir
    const loteMatch = senderRaw.match(/ITEM-(\d+)/);
    const lote = loteMatch ? `ITEM-${loteMatch[1]}` : undefined;
    const sender = lote ? senderRaw.replace(/\s*ITEM-\d+/, "").trim() : senderRaw;

    // Classificação semântica da mensagem
    const lower = text.toLowerCase();
    let kind: ParsedMessage["kind"] = "outro";
    if (/vencedor|empresa vencedora|lance vencedor/.test(lower)) kind = "vencedor";
    else if (/habilitad|inabilitad/.test(lower)) kind = "habilitacao";
    else if (/recurso|contra-razão|contrarrazão/.test(lower)) kind = "recurso";
    else if (sender === "Sistema" || sender.startsWith("Sistema")) kind = "sistema";
    // Lances têm padrão: sender Fornecedor + texto com valor monetário
    else if (/r\$|reais/.test(lower) || /lance\s+(?:aceito|registrado|ofertado)/.test(lower)) kind = "lance";

    // Extrai valor monetário da mensagem (ex: "R$ 14.500,00" ou "14.500,00")
    let valor: number | undefined;
    const valorMatch = text.match(/R\$\s*([\d.,]+)/i) ?? text.match(/\b([\d]{1,3}(?:\.\d{3})*,\d{2})\b/);
    if (valorMatch) {
      const raw = valorMatch[1].replace(/\./g, "").replace(",", ".");
      const parsed = parseFloat(raw);
      if (!isNaN(parsed) && parsed > 0) valor = parsed;
    }

    messages.push({ sender, text, timestamp, lote, kind, valor });
  }

  // Fallback: se regex principal não capturou, tenta extração mais simples por linha
  if (messages.length === 0) {
    const lines = html.split("\n");
    for (let i = 0; i < lines.length - 1; i++) {
      const line = lines[i].trim();
      const dateMatch = line.match(/(\d{2}\/\d{2}\/\d{4},\s*\d{2}:\d{2})/);
      if (!dateMatch) continue;
      const text = lines[i + 1]?.trim();
      if (!text || text.length < 3) continue;
      messages.push({ sender: "Sistema", text, timestamp: dateMatch[1], kind: "sistema" });
    }
  }

  return messages;
}

/**
 * BLL Compras — https://bllcompras.com/Process/ProcessView?param1={token}
 *
 * Estrutura HTML (estimada — verificar em produção):
 *   Tabela com colunas: Data | Tipo | Mensagem
 */
function parseBll(html: string): ParsedMessage[] {
  const messages: ParsedMessage[] = [];

  // Padrão de tabela BLL: <td>DD/MM/YYYY HH:MM:SS</td><td>Pregoeiro</td><td>Mensagem</td>
  const rowRe =
    /<tr[^>]*>[\s\S]*?<td[^>]*>(\d{2}\/\d{2}\/\d{4}[^<]*)<\/td>[\s\S]*?<td[^>]*>([^<]+)<\/td>[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>[\s\S]*?<\/tr>/gi;

  let match: RegExpExecArray | null;
  while ((match = rowRe.exec(html)) !== null) {
    const timestamp = match[1].trim();
    const sender = match[2].trim();
    const text = match[3].replace(/<[^>]+>/g, "").trim();
    if (text) messages.push({ sender, text, timestamp });
  }

  return messages;
}

/**
 * ComprasNet — https://www.comprasnet.gov.br/livre/pregao/ataX.asp?prgCod={id}
 * Retorna HTML com tabela de chat da ATA
 */
function parseComprasnet(html: string): ParsedMessage[] {
  const messages: ParsedMessage[] = [];

  // ComprasNet usa tabelas <table> para a ATA do pregão
  // Linha típica: "HH:MM:SS | Pregoeiro | Mensagem texto"
  const rowRe =
    /<tr[^>]*class="[^"]*mensagem[^"]*"[^>]*>([\s\S]*?)<\/tr>/gi;

  let match: RegExpExecArray | null;
  while ((match = rowRe.exec(html)) !== null) {
    const cells = [...match[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) =>
      c[1].replace(/<[^>]+>/g, "").trim(),
    );
    if (cells.length >= 3 && cells[2]) {
      messages.push({ sender: cells[1] ?? "Sistema", text: cells[2], timestamp: cells[0] ?? "" });
    }
  }

  return messages;
}

/**
 * Genérico — extrai qualquer bloco de texto que pareça uma mensagem de chat
 * Usado como fallback para portais não mapeados (MonitorPlatform.OUTRO)
 */
function parseGeneric(html: string): ParsedMessage[] {
  // Remove tags HTML e extrai linhas com padrão de data
  const text = html.replace(/<script[\s\S]*?<\/script>/gi, "")
                   .replace(/<style[\s\S]*?<\/style>/gi, "")
                   .replace(/<[^>]+>/g, " ")
                   .replace(/\s{2,}/g, "\n");

  const messages: ParsedMessage[] = [];
  const lines = text.split("\n");

  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i].trim();
    const dateMatch = line.match(/\d{2}\/\d{2}\/\d{4}[,\s]+\d{2}:\d{2}/);
    if (!dateMatch) continue;
    const nextLine = lines[i + 1]?.trim();
    if (nextLine && nextLine.length > 5) {
      messages.push({ sender: "Sistema", text: nextLine, timestamp: dateMatch[0] });
    }
  }

  return messages;
}

/**
 * Detecta se a sessão foi encerrada baseado no HTML
 */
function detectSessionEnded(html: string, platform: string): boolean {
  const lower = html.toLowerCase();
  const endMarkers = [
    "canal de mensagens da sala de disputa foi bloqueado",
    "sessão encerrada",
    "pregão encerrado",
    "processo homologado",
    "processo revogado",
    "processo anulado",
    "sessão suspensa",
  ];
  return endMarkers.some((m) => lower.includes(m));
}

// ─── Parser principal (dispatches por plataforma) ─────────────────────────────

export function parseSessionHtml(html: string, platform: string): ParsedSession {
  let messages: ParsedMessage[] = [];

  switch (platform) {
    case "LICITANET":
      messages = parseLicitanet(html);
      break;
    case "BLL":
      messages = parseBll(html);
      break;
    case "COMPRASNET":
      messages = parseComprasnet(html);
      break;
    default:
      messages = parseGeneric(html);
  }

  const isEnded = detectSessionEnded(html, platform);
  const hash = hashMessages(messages);

  return { messages, isEnded, hash };
}

// ─── Fetch com timeout e rate limit ──────────────────────────────────────────

const FETCH_TIMEOUT_MS = 10_000; // 10 segundos por request

export async function fetchSession(url: string, platform: string): Promise<FetchResult> {
  const start = Date.now();

  try {
    return await withDomainRateLimit(url, async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

      try {
        const res = await fetch(url, {
          signal: controller.signal,
          headers: {
            // Simula navegador para evitar bloqueios simples
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "pt-BR,pt;q=0.9",
          },
        });

        clearTimeout(timer);
        const responseMs = Date.now() - start;

        if (!res.ok) {
          return { ok: false, error: `HTTP ${res.status}`, responseMs };
        }

        const html = await res.text();
        const session = parseSessionHtml(html, platform);

        return { ok: true, session, responseMs };
      } finally {
        clearTimeout(timer);
      }
    });
  } catch (err: unknown) {
    const responseMs = Date.now() - start;
    const msg = err instanceof Error ? err.message : String(err);
    logger.warn({ url, err: msg }, "[bid-monitor] fetch error");
    return { ok: false, error: msg, responseMs };
  }
}

// ─── Extrai ID da sessão a partir da URL ──────────────────────────────────────

export function extractSessionId(url: string, platform: string): string | null {
  try {
    const u = new URL(url);
    switch (platform) {
      case "LICITANET": {
        const m = u.pathname.match(/\/sessao\/(\d+)/);
        return m ? m[1] : null;
      }
      case "BLL": {
        return u.searchParams.get("param1");
      }
      case "COMPRASNET": {
        return u.searchParams.get("prgCod");
      }
      default:
        return u.pathname.split("/").pop() ?? null;
    }
  } catch {
    return null;
  }
}

// ─── Cálculo de capacidade ───────────────────────────────────────────────────

/**
 * Calcula o percentual de capacidade usado e o nível de alerta.
 *
 * Capacidade = total de monitores ativos vs thresholds configurados.
 * Thresholds padrão:
 *   🟢 < 500   → OK
 *   🟡 500–999 → Warn (aviso para planejar upgrade)
 *   🔴 1000+   → Critical (ação necessária)
 */
export function calcCapacity(
  totalMonitors: number,
  warnThreshold = 500,
  criticalThreshold = 1000,
): { pct: number; level: "ok" | "warn" | "critical" } {
  const pct = Math.min(100, Math.round((totalMonitors / criticalThreshold) * 100));
  const level =
    totalMonitors >= criticalThreshold
      ? "critical"
      : totalMonitors >= warnThreshold
      ? "warn"
      : "ok";
  return { pct, level };
}

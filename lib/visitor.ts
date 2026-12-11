/**
 * lib/visitor.ts
 *
 * Classificação de visitante para o funil: distingue humano real de
 * scanner de email (SafeLinks/Proofpoint/Apple MPP) e de acesso interno
 * (usuário logado testando links).
 *
 * Sinais usados:
 *  - User-Agent (headless, crawler, previews)
 *  - ASN do IP (headers x-vercel-ip-* — gateways rodam em datacenter US)
 *  - Geografia (produto é BR-only; ASN de nuvem + país estrangeiro = scanner)
 *  - Sessão autenticada (cookie sessionToken válido → "self")
 *  - Tempo desde o envio do email (clique <2min após envio = máquina)
 */

import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";

export type VisitorKind = "human" | "scanner" | "self";

export interface VisitorInfo {
  kind: VisitorKind;
  score: number;
  reasons: string[];
  ua?: string;
  asn?: string;
  country?: string;
  city?: string;
  ip?: string;
}

// ASNs de gateways de email e clouds que pré-renderizam links.
// (SafeLinks roda em Azure/Microsoft; Proofpoint/Mimecast em ASNs próprios.)
const SCANNER_ASNS = new Set([
  "8075", "8068", "8069", "8070", "8071", "8072", "8073", "8074", "12076", "3598", // Microsoft/Azure
  "16509", "14618", "8987",                                                        // Amazon AWS
  "15169", "396982", "19527",                                                      // Google Cloud/Gmail prefetch
  "22843", "22844",                                                                // Proofpoint
  "21581",                                                                         // Mimecast
  "19551",                                                                         // Imperva/Incapsula
  "13335",                                                                         // Cloudflare (fetchers/workers)
  "20940", "16625",                                                                // Akamai (usado por alguns gateways)
]);

const SCANNER_UA_RE =
  /bot|crawler|spider|headless|phantom|slurp|curl|wget|python-requests|go-http-client|java\/|okhttp|preview|linkcheck|validator|scan|safe.?link|proofpoint|mimecast|barracuda|trend ?micro|postman|insomnia|axios|node-fetch|undici|zgrab/i;

/**
 * Metadados do request vindos do edge da Vercel.
 * Em dev/local esses headers não existem — retorna undefined e não penaliza.
 */
export function getVisitorMeta(req: NextRequest) {
  const h = req.headers;
  return {
    ua: h.get("user-agent") ?? undefined,
    asn: h.get("x-vercel-ip-asn") ?? undefined,
    country: h.get("x-vercel-ip-country") ?? undefined,
    city: h.get("x-vercel-ip-city") ?? undefined,
    ip: (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || undefined,
  };
}

/** Sessão válida → é alguém logado (você/equipe testando), não o lead. */
async function hasValidSession(req: NextRequest): Promise<boolean> {
  const token = req.cookies.get("sessionToken")?.value;
  if (!token) return false;
  try {
    const session = await prisma.session.findUnique({
      where: { token },
      select: { expiresAt: true },
    });
    return !!session && session.expiresAt > new Date();
  } catch {
    return false;
  }
}

/**
 * Gap em segundos entre o último email:sent do destinatário e agora.
 * Scanner clica segundos após o envio; humano demora minutos/horas.
 */
async function secondsSinceLastEmailSent(email?: string): Promise<number | null> {
  if (!email) return null;
  try {
    const ev = await prisma.funnelEvent.findFirst({
      where: { email, event: "email:sent" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    if (!ev) return null;
    return Math.round((Date.now() - ev.createdAt.getTime()) / 1000);
  } catch {
    return null;
  }
}

/**
 * Classifica eventos de engajamento de email vindos do webhook (Resend/Brevo).
 * Não há request de navegador — usa o UA/IP que o provider capturou no
 * pixel/clique + o tempo desde o envio.
 *  - opened/clicked <2min após o envio → scanner (gateway pré-renderiza)
 *  - UA de bot no clique → scanner
 */
export async function classifyEmailEngagement(opts: {
  email?: string;
  ua?: string;
  ip?: string;
  /** true se o clique foi no link honeypot invisível — prova definitiva de máquina */
  isHoneypot?: boolean;
}): Promise<VisitorInfo> {
  const info: VisitorInfo = {
    kind: "human",
    score: 0,
    reasons: [],
    ua: opts.ua?.slice(0, 200),
  };

  if (opts.isHoneypot) {
    info.score += 10;
    info.reasons.push("honeypot_click");
  }

  if (opts.ua && SCANNER_UA_RE.test(opts.ua)) {
    info.score += 4;
    info.reasons.push("ua_scanner");
  }

  const gap = await secondsSinceLastEmailSent(opts.email);
  if (gap != null) {
    if (gap < 120) {
      info.score += 3;
      info.reasons.push("instant_engagement");
    } else if (gap < 600) {
      info.score += 1;
      info.reasons.push("fast_engagement");
    }
    (info as any).openGapSeconds = gap;
  }

  // Rajada de cliques: >=3 cliques do mesmo email em janela de 90s é padrão
  // de scanner percorrendo todos os links (humano clica 1-2 links, espaçados).
  // Janela curta proposital: gateway prefetcha em segundos; com janela de
  // minutos um humano que clicasse depois do prefetch herdaria o rótulo.
  if (opts.email) {
    try {
      const recentClicks = await prisma.funnelEvent.count({
        where: {
          email: opts.email,
          event: "email:clicked",
          createdAt: { gte: new Date(Date.now() - 90 * 1000) },
        },
      });
      if (recentClicks >= 2) {
        info.score += 4;
        info.reasons.push("click_burst");
      }
    } catch {}
  }

  if (info.score >= 4) info.kind = "scanner";
  return info;
}

/**
 * Classifica o visitante. Assíncrona porque pode consultar sessão e
 * timing do último email enviado.
 */
export async function classifyVisitor(
  req: NextRequest,
  opts: { email?: string } = {},
): Promise<VisitorInfo> {
  const meta = getVisitorMeta(req);
  const info: VisitorInfo = {
    kind: "human",
    score: 0,
    reasons: [],
    ua: meta.ua?.slice(0, 200),
    asn: meta.asn,
    country: meta.country,
    city: meta.city,
    ip: meta.ip,
  };

  // 1. Sessão autenticada → acesso interno (teste/admin)
  if (await hasValidSession(req)) {
    info.kind = "self";
    info.reasons.push("authenticated_session");
    return info;
  }

  // 1b. Mesmo IP de um acesso autenticado recente → provavelmente o dono
  // testando em aba anônima (sem cookie de sessão). Sem isso, cada teste
  // interno gera signup:start/abandoned falsos no funil.
  if (meta.ip) {
    try {
      const seen = await prisma.$queryRaw<{ "?column?": number }[]>`
        SELECT 1 FROM "FunnelEvent"
        WHERE "createdAt" > now() - interval '24 hours'
          AND data->>'visitorKind' = 'self'
          AND data->'visitor'->>'ip' = ${meta.ip}
        LIMIT 1`;
      if (seen.length > 0) {
        info.kind = "self";
        info.reasons.push("shared_ip_with_self");
        return info;
      }
    } catch {}
  }

  // 2. Pontuação de scanner
  if (meta.ua && SCANNER_UA_RE.test(meta.ua)) {
    info.score += 4;
    info.reasons.push("ua_scanner");
  }
  if (meta.asn && SCANNER_ASNS.has(meta.asn)) {
    info.score += 4;
    info.reasons.push("asn_datacenter");
  }
  if (meta.country && meta.country !== "BR") {
    info.score += 2;
    info.reasons.push("country_foreign");
  }
  if (!meta.ua) {
    info.score += 1;
    info.reasons.push("no_user_agent");
  }

  // 3. Timing: evento logo após o envio do email = máquina
  const gap = await secondsSinceLastEmailSent(opts.email);
  if (gap != null) {
    if (gap < 120) {
      info.score += 3;
      info.reasons.push("instant_click");
    } else if (gap < 600) {
      info.score += 1;
      info.reasons.push("fast_click");
    }
  }

  if (info.score >= 4) info.kind = "scanner";
  return info;
}

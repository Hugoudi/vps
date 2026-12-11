/**
 * GET /api/email/hp?e=<base64url(email)>
 *
 * Honeypot anti-scanner. O link é injetado invisível (display:none) nos
 * templates de outreach — nenhum humano o vê ou clica. Quem chega aqui é
 * gateway de segurança (SafeLinks, Proofpoint, Mimecast) ou crawler que
 * resolve todos os links do email.
 *
 * Efeito: registra `email:honeypot` com o fingerprint do request e rotula
 * retroativamente os eventos daquele email como `visitorKind=scanner`,
 * corrigindo as métricas de engajamento.
 *
 * Propositalmente NÃO está no geo-block do middleware — scanners rodam em
 * datacenters fora do BR e é exatamente isso que queremos detectar.
 * Sem efeito colateral para o destinatário (não é unsubscribe nem ação).
 */
import { NextRequest, NextResponse } from "next/server";
import { getVisitorMeta } from "@/lib/visitor";
import { markEmailAsScanner, trackFunnelEvent } from "@/lib/funnel-db";

export const runtime = "nodejs";

const PIXEL_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64",
);

function decodeEmail(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
    const email = Buffer.from(b64, "base64").toString("utf-8").trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const email = decodeEmail(req.nextUrl.searchParams.get("e"));

  if (email) {
    const meta = getVisitorMeta(req);
    const labeled = await markEmailAsScanner(email);
    // await obrigatório: na Vercel a lambda congela após a resposta e
    // promises fire-and-forget são mortas antes de escrever no banco.
    await trackFunnelEvent({
      stage: "acquisition",
      event: "email:honeypot",
      email,
      data: {
        retroLabeled: labeled,
        visitorKind: "scanner",
        visitor: {
          ua: meta.ua?.slice(0, 200),
          asn: meta.asn,
          country: meta.country,
          ip: meta.ip,
        },
      },
    }).catch(() => {});
    console.log(`[hp] honeypot hit: ${email} asn=${meta.asn ?? "-"} country=${meta.country ?? "-"} labeled=${labeled}`);
  }

  return new NextResponse(PIXEL_GIF, {
    headers: {
      "Content-Type": "image/gif",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

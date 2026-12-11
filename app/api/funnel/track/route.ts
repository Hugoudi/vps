/**
 * POST /api/funnel/track
 *
 * Registra eventos do funil vindos do client-side (signup:start, signup:abandoned, etc.)
 * Não exige autenticação — eventos pré-cadastro não têm sessão.
 * Rate limitado pelo middleware.
 */

import { NextRequest, NextResponse } from "next/server";
import { trackFunnelEvent } from "@/lib/funnel-db";
import { classifyVisitor } from "@/lib/visitor";

const ALLOWED_EVENTS = new Set([
  "convite:viewed",
  "convite:token_error",
  "signup:start",
  "signup:abandoned",
  "signup:error",
  "homologation:view",
  "homologation:signup_click",
  "checkout:started",
  "landing:loaded_from_email",
  "landing:cnpj_submitted",
  "landing:cnpj_result_viewed",
  "landing:item_click",
  "landing:cta_click",
  "landing:lead_captured",
  "landing:pricing_viewed",
  "landing:recovery_sent",
  "onboarding:started",
  "welcome:step_viewed",
  "tawk:identified",
  "tawk:not_loaded",
]);

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { event, stage, email, sessionId, source, campaignId, signupToken, data } = body;

    if (!event || !stage) {
      return NextResponse.json({ error: "Missing event or stage" }, { status: 400 });
    }

    // Whitelist de eventos permitidos do client
    if (!ALLOWED_EVENTS.has(event)) {
      return NextResponse.json({ error: "Event not allowed from client" }, { status: 403 });
    }

    // Classifica o visitante (humano / scanner de email / sessão interna).
    // Eventos continuam gravados — mas rotulados via data.visitorKind para
    // o relatório filtrar bots sem perder visibilidade.
    const visitor = await classifyVisitor(req, { email });

    await trackFunnelEvent({
      stage,
      event,
      email: email ?? undefined,
      sessionId: sessionId ?? undefined,
      source: source ?? undefined,
      campaignId: campaignId ?? undefined,
      // signupToken vai dentro de data — FunnelEvent não tem coluna própria
      data: {
        ...(data ?? {}),
        ...(signupToken ? { signupToken } : {}),
        visitorKind: visitor.kind,
        visitor: {
          asn: visitor.asn,
          country: visitor.country,
          city: visitor.city,
          ip: visitor.ip,
          score: visitor.score,
          reasons: visitor.reasons,
          ua: visitor.ua,
        },
      },
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
}

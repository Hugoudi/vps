/**
 * POST /api/funnel/activity
 *
 * Telemetria de produto para usuários AUTENTICADOS — registra o que cada
 * usuário fez dentro do app (telas visitadas, buscas, features usadas).
 * Resolve a sessão server-side e grava com userId/organizationId, para a
 * jornada individual em /admin/funnel?email=X mostrar o rastro completo.
 *
 * Diferente de /api/funnel/track (anônimo, pré-cadastro): aqui quem não
 * tem sessão é descartado em silêncio — não é tráfego público.
 */

import { NextRequest, NextResponse } from "next/server";
import { getUserSession } from "@/lib/auth";
import { trackFunnelEvent } from "@/lib/funnel-db";

export const runtime = "nodejs";

const ALLOWED_EVENTS = new Set([
  "app:page_view",      // qualquer tela do app (path + query)
  "app:search",         // busca em listas (termo)
  "app:bid_view",       // abriu detalhe de edital/licitação
  "app:feature_used",   // usou uma feature específica (data.feature)
  "onboarding:step",    // avanço no wizard do /welcome (from → to)
  "onboarding:completed",   // usuário saiu do wizard pro app
  "onboarding:whatsapp",    // salvou número de WhatsApp no wizard
  "onboarding:password_set",   // definiu senha no passo 5
  "onboarding:password_skipped", // pulou o passo da senha
  "checkout:viewed",    // abriu tela de pagamento
  "checkout:clicked",   // clicou num CTA de cobrança
  "checkout:brick_ready", // formulario de pagamento terminou de montar
  "checkout:error",     // erro ao iniciar/submeter checkout
  "paywall:viewed",     // bateu em limite/paywall
  "payment:submitted",  // enviou pagamento (Brick)
  "payment:approved",   // aprovado na hora
  "payment:pending",    // Pix/boleto gerado, aguardando compensação
  "payment:rejected",   // pagamento recusado
]);

export async function POST(req: NextRequest) {
  try {
    const user = await getUserSession();
    // Sem sessão = descarta (tracking interno só faz sentido autenticado)
    if (!user) return NextResponse.json({ ok: true });

    const { event, data } = await req.json().catch(() => ({}));
    if (!event || !ALLOWED_EVENTS.has(event)) {
      return NextResponse.json({ ok: true });
    }

    await trackFunnelEvent({
      stage:          event.startsWith("checkout:") || event.startsWith("payment:")
        ? "conversion"
        : "activation",
      event,
      email:          user.email,
      userId:         user.id,
      organizationId: user.organizationId ?? undefined,
      source:         "in_app",
      data:           data ?? {},
    });

    return NextResponse.json({ ok: true });
  } catch {
    // Telemetria nunca quebra o app
    return NextResponse.json({ ok: true });
  }
}

/**
 * GET /api/billing/payment-status?id=MP_PAYMENT_ID
 *
 * Consulta o status de um pagamento específico no MP. A página de checkout
 * usa para saber quando o Pix foi pago — sem depender do status da org
 * (que pode já estar ACTIVE por outro pagamento).
 */
import { NextRequest, NextResponse } from "next/server";
import { requireOrgAuth } from "@/lib/auth";
import { mpPayment } from "@/lib/mercado-pago";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  let orgId: string;
  try {
    const user = await requireOrgAuth();
    orgId = user.organizationId;
  } catch {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  const id = req.nextUrl.searchParams.get("id");
  if (!id || !/^\d+$/.test(id)) {
    return NextResponse.json({ error: "payment id inválido" }, { status: 422 });
  }

  try {
    const payment = await mpPayment.get({ id });

    // Confirma que o pagamento pertence à org da sessão — sem isso
    // qualquer autenticado consultaria o status de cobranças alheias.
    let refOrg: string | null = null;
    try { refOrg = JSON.parse(payment.external_reference ?? "{}").organizationId ?? null; } catch {}
    if (refOrg !== orgId) {
      return NextResponse.json({ error: "Pagamento não pertence a esta organização" }, { status: 404 });
    }

    return NextResponse.json({
      status: payment.status,
      statusDetail: payment.status_detail,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? "Erro ao consultar pagamento" }, { status: 502 });
  }
}

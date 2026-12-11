/**
 * POST /api/admin/mp-test-payment
 *   Cria uma preferência de teste no MP sandbox e retorna o link de pagamento
 *
 * GET /api/admin/mp-test-payment?preferenceId=xxx
 *   Verifica se o pagamento foi processado e se o webhook chegou
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";

const MP_API = "https://api.mercadopago.com";

async function mpFetch(path: string, method = "GET", body?: any) {
  const token = process.env.MP_ACCESS_TOKEN ?? "";
  const res = await fetch(`${MP_API}${path}`, {
    method,
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

// POST — criar preferência de teste
export async function POST(req: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  let body: any = {};
  try { body = await req.json(); } catch {}

  const plan = body.plan ?? "PROFESSIONAL";
  const period = body.period ?? "monthly";
  const amount = body.amount ?? 1; // R$ 1,00 para teste
  const description = body.description ?? "Teste de Pagamento — LiciteAgora";

  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "https://liciteagora.com.br").replace(/\/$/, "");

  // Criar preferência no MP
  const pref = await mpFetch("/checkout/preferences", "POST", {
    items: [{
      id: `test_${plan}_${period}`,
      title: description,
      quantity: 1,
      unit_price: amount,
      currency_id: "BRL",
    }],
    payer: {
      name: "Empresa Teste LTDA",
      email: "teste@empresa.com.br",
    },
    back_urls: {
      success: `${baseUrl}/admin/mp-test-payment?status=approved`,
      pending: `${baseUrl}/admin/mp-test-payment?status=pending`,
      failure: `${baseUrl}/admin/mp-test-payment?status=failure`,
    },
    auto_return: "approved",
    external_reference: JSON.stringify({
      organizationId: "test-mp-payment",
      plan,
      period,
      type: "test_payment",
      testMode: true,
    }),
    notification_url: `${baseUrl}/api/billing/webhook-mp`,
    statement_descriptor: "LICITEAGORA",
  });

  if (pref.status >= 400) {
    logger.error({ pref: pref.data }, "[mp-test-payment] Error creating preference");
    return NextResponse.json({ error: "Erro ao criar preferência", details: pref.data }, { status: 500 });
  }

  return NextResponse.json({
    preferenceId: pref.data.id,
    initPoint: pref.data.init_point,
    sandboxInitPoint: pref.data.sandbox_init_point,
    amount,
    description,
    externalReference: pref.data.external_reference,
  });
}

// GET — verificar status do pagamento
export async function GET(req: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const { searchParams } = req.nextUrl;
  const preferenceId = searchParams.get("preferenceId");
  const paymentId = searchParams.get("paymentId");

  const result: any = { preferenceId, paymentId };

  // 1. Buscar preferência no MP
  if (preferenceId) {
    const pref = await mpFetch(`/checkout/preferences/${preferenceId}`);
    if (pref.status === 200) {
      result.preference = {
        id: pref.data.id,
        status: pref.data.status,
        items: pref.data.items,
        externalReference: pref.data.external_reference,
        payer: pref.data.payer,
      };
    }
  }

  // 2. Buscar pagamento no MP (se tiver ID)
  if (paymentId) {
    const pay = await mpFetch(`/v1/payments/${paymentId}`);
    if (pay.status === 200) {
      result.payment = {
        id: pay.data.id,
        status: pay.data.status,
        statusDetail: pay.data.status_detail,
        amount: pay.data.transaction_amount,
        method: pay.data.payment_method_id,
        payerEmail: pay.data.payer?.email,
        externalReference: pay.data.external_reference,
        dateApproved: pay.data.date_approved,
      };
    }
  }

  // 3. Buscar webhook logs relacionados
  const ref = result.preference?.externalReference ?? result.payment?.externalReference;
  let orgId: string | null = null;
  try {
    const parsed = JSON.parse(ref ?? "{}");
    orgId = parsed.organizationId ?? null;
  } catch {}

  if (orgId || paymentId) {
    const logs = await prisma.mercadoPagoWebhookLog.findMany({
      where: {
        OR: [
          ...(paymentId ? [{ paymentId: String(paymentId) }] : []),
          ...(orgId ? [{ orgId }] : []),
        ],
      },
      orderBy: { receivedAt: "desc" },
      take: 10,
      select: {
        id: true,
        mpEventId: true,
        eventType: true,
        status: true,
        paymentId: true,
        errorMessage: true,
        receivedAt: true,
      },
    });
    result.webhookLogs = logs;
    result.webhookReceived = logs.length > 0;
    result.webhookProcessed = logs.some((l) => l.status === "processed");
  }

  // 4. Buscar organização de teste
  if (orgId) {
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { id: true, name: true, status: true, plan: true, mpPaymentId: true },
    });
    result.organization = org;
  }

  return NextResponse.json(result);
}

/**
 * POST /api/billing/checkout-onetime-mp
 *
 * Cria um pagamento único no Mercado Pago (ideal para Pix à vista do plano anual).
 * Retorna a URL do checkout (init_point) ou QR code.
 *
 * Body: { plan: "PROFESSIONAL" | "EMPRESARIAL" | "PERSONALIZADO" }
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  mpPreference,
  getMpPlanPrice,
  getMpPlanName,
  getMpBackUrls,
  getBfPrice,
} from "@/lib/mercado-pago";
import { logger } from "@/lib/logger";
import { trackCheckoutStarted } from "@/lib/funnel-db";

const BodySchema = z.object({
  plan: z.enum(["PROFESSIONAL", "EMPRESARIAL", "PERSONALIZADO"]),
});

export async function POST(req: NextRequest) {
  const [user, authErr] = await requirePermission("canAccessConfig");
  if (authErr) return authErr;

  const body = await req.json().catch(() => ({}));
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 422 });
  }

  const { plan } = parsed.data;

  const org = await prisma.organization.findUnique({
    where: { id: user.organizationId! },
    include: { user: { take: 1, select: { email: true, name: true } } },
  });
  if (!org) {
    return NextResponse.json({ error: "Organização não encontrada" }, { status: 404 });
  }

  const bfPrice = getBfPrice(org, plan, "annual");
  const bfOk = bfPrice !== null;
  const price = bfPrice ?? getMpPlanPrice(plan, "annual");
  if (!price) {
    return NextResponse.json({ error: "Plano não configurado" }, { status: 503 });
  }

  const orgUser = org.user[0];
  const customerEmail = orgUser?.email ?? `financeiro+${org.id}@liciteagora.com.br`;
  const customerName = org.razaoSocial || org.name;
  const planName = getMpPlanName(plan, "annual");
  const backUrls = getMpBackUrls();

  try {
    // Checkout Pro com Pix como método preferencial (o usuário também pode usar cartão/boleto)
    const preference = await mpPreference.create({
      body: {
        items: [
          {
            id: `${plan}_annual_onetime`,
            title: `${planName} — Pagamento único`,
            quantity: 1,
            unit_price: price,
            currency_id: "BRL",
          },
        ],
        payer: {
          name: customerName,
          email: customerEmail,
        },
        payment_methods: {
          // Pix disponível junto com cartão e boleto
          excluded_payment_types: [],
          installments: 1,
        },
        back_urls: backUrls,
        auto_return: "approved",
        external_reference: JSON.stringify({
          organizationId: org.id,
          plan,
          period: "annual",
          type: "onetime_annual",
          bf: bfOk,
        }),
        notification_url: `${process.env.NEXT_PUBLIC_APP_URL}/api/billing/webhook-mp`,
        statement_descriptor: "LICITEAGORA",
      },
    });

    await prisma.organization.update({
      where: { id: org.id },
      data: { mpInvoiceUrl: preference.init_point ?? null },
    });

    logger.info({ orgId: org.id, preferenceId: preference.id }, "[billing/checkout-onetime-mp] Checkout Pro preference created");
    trackCheckoutStarted(org.id, plan, price).catch(() => {});

    return NextResponse.json({
      url: preference.init_point ?? `${process.env.NEXT_PUBLIC_APP_URL}/config/plan`,
      preferenceId: preference.id,
    });
  } catch (err: any) {
    logger.error({ err: err?.message, orgId: org.id }, "[billing/checkout-onetime-mp] Mercado Pago error");
    return NextResponse.json(
      { error: `Erro ao criar cobrança: ${err?.message ?? "verifique as configurações do Mercado Pago."}` },
      { status: 502 }
    );
  }
}

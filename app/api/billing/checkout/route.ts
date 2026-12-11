/**
 * POST /api/billing/checkout
 *
 * Cria um Checkout Pro do Mercado Pago (Preference).
 * O usuário escolhe o método de pagamento na página do MP: Pix, Cartão ou Boleto.
 * Pagamento é imediato via Checkout Pro.
 *
 * Body: { plan: "PROFESSIONAL" | "EMPRESARIAL" | "PERSONALIZADO", period: "monthly" | "annual", billingType?: "PIX" | "CREDIT_CARD" }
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
} from "@/lib/mercado-pago";
import { trackCheckoutStarted } from "@/lib/funnel-db";
import { logger } from "@/lib/logger";

const BodySchema = z.object({
  plan:        z.enum(["PROFESSIONAL", "EMPRESARIAL", "PERSONALIZADO"]),
  period:      z.enum(["monthly", "annual"]).optional().default("monthly"),
  billingType: z.enum(["PIX", "CREDIT_CARD", "UNDEFINED"]).optional().default("UNDEFINED"),
});

export async function POST(req: NextRequest) {
  const [user, authErr] = await requirePermission("canAccessConfig");
  if (authErr) return authErr;

  const body = await req.json().catch(() => ({}));
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 422 });
  }

  const { plan, period } = parsed.data;
  let price = getMpPlanPrice(plan, period);
  if (!price) {
    return NextResponse.json({ error: "Plano não configurado" }, { status: 503 });
  }

  const org = await prisma.organization.findUnique({
    where: { id: user.organizationId! },
    include: { user: { take: 1, select: { email: true, name: true } } },
  });
  if (!org) {
    return NextResponse.json({ error: "Organização não encontrada" }, { status: 404 });
  }

  // Black Friday: org que veio do email até 30/11 paga R$97/mês ou R$780/ano — vitalício.
  if (org.bfPromo && plan === "PROFESSIONAL") price = period === "annual" ? 780 : 97;

  const orgUser = org.user[0];
  const customerEmail = orgUser?.email ?? `financeiro+${org.id}@liciteagora.com.br`;
  const customerName = org.razaoSocial || org.name;
  const planName = getMpPlanName(plan, period);
  const backUrls = getMpBackUrls();

  try {
    const preference = await mpPreference.create({
      body: {
        items: [
          {
            id: `${plan}_${period}`,
            title: planName,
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
          excluded_payment_types: [],
          installments: period === "annual" ? 12 : 1,
        },
        back_urls: backUrls,
        auto_return: "approved",
        external_reference: JSON.stringify({
          organizationId: org.id,
          plan,
          period,
          type: "checkout_pro",
        }),
        notification_url: `${process.env.NEXT_PUBLIC_APP_URL}/api/billing/webhook-mp`,
        statement_descriptor: "LICITEAGORA",
      },
    });

    // Plano só é aplicado no webhook após pagamento aprovado — gravar aqui
    // desbloqueava features pagas de graça e trancava o retry em /config/plan.
    await prisma.organization.update({
      where: { id: org.id },
      data: {
        mpInvoiceUrl: preference.init_point ?? null,
      },
    });

    logger.info({ orgId: org.id, preferenceId: preference.id }, "[billing/checkout] Mercado Pago preference created");
    trackCheckoutStarted(org.id, plan, price).catch(() => {});

    return NextResponse.json({
      url: preference.init_point ?? `${process.env.NEXT_PUBLIC_APP_URL}/config/plan`,
      preferenceId: preference.id,
    });
  } catch (err: any) {
    logger.error({ err: err?.message, orgId: org.id }, "[billing/checkout] Mercado Pago error");
    return NextResponse.json(
      { error: `Erro ao criar checkout: ${err?.message ?? "verifique as configurações do Mercado Pago."}` },
      { status: 502 }
    );
  }
}


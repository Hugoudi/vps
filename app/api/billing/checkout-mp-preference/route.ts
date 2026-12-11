/**
 * POST /api/billing/checkout-mp-preference
 *
 * Cria uma Preference do Mercado Pago e retorna o preferenceId para o Brick.
 * Usado pelo checkout embutido (Bricks) em /checkout/[plan].
 *
 * Body: { plan, period }
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  mpPreference,
  getEffectivePrice,
  getBfPrice,
  getMpPlanName,
  getMpBackUrls,
} from "@/lib/mercado-pago";
import { logger } from "@/lib/logger";
import { trackCheckoutStarted } from "@/lib/funnel-db";

const BodySchema = z.object({
  plan:   z.enum(["PROFESSIONAL", "EMPRESARIAL", "PERSONALIZADO"]),
  period: z.enum(["monthly", "annual"]).optional().default("monthly"),
});

export async function POST(req: NextRequest) {
  const [user, authErr] = await requirePermission("canAccessConfig");
  if (authErr) return authErr;

  const body   = await req.json().catch(() => ({}));
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 422 });
  }

  const { plan, period } = parsed.data;
  const org = await prisma.organization.findUnique({
    where: { id: user.organizationId! },
    include: { user: { take: 1, select: { email: true, name: true } } },
  });
  if (!org) {
    return NextResponse.json({ error: "Organização não encontrada" }, { status: 404 });
  }

  // Black Friday até 30/11: PROFESSIONAL/EMPRESARIAL a R$97/mês ou R$780/ano
  const bfPrice = getBfPrice(org, plan, period);
  const bfEligible = bfPrice !== null;
  const price = bfPrice ?? getEffectivePrice(user.email, plan, period);
  if (!price) {
    return NextResponse.json({ error: "Plano não configurado" }, { status: 503 });
  }

  const orgUser = org.user[0];
  const customerEmail = orgUser?.email ?? `financeiro+${org.id}@liciteagora.com.br`;
  const customerName  = org.razaoSocial || org.name;
  const planName      = getMpPlanName(plan, period);
  const backUrls      = getMpBackUrls();

  try {
    const preference = await mpPreference.create({
      body: {
        items: [{
          id:         `${plan}_${period}`,
          title:      planName,
          quantity:   1,
          unit_price: price,
          currency_id: "BRL",
        }],
        payer: { name: customerName, email: customerEmail },
        payment_methods: {
          excluded_payment_types: [],
          installments: period === "annual" ? 12 : 1,
          default_installments: 1,
        },
        back_urls: backUrls,
        auto_return: "approved",
        external_reference: JSON.stringify({
          organizationId: org.id,
          plan,
          period,
          type: "checkout_pro",
          bf: bfEligible,
        }),
        notification_url: `${process.env.NEXT_PUBLIC_APP_URL}/api/billing/webhook-mp`,
        statement_descriptor: "LICITEAGORA",
      },
    });

    // Plano só é aplicado no webhook após pagamento aprovado.
    await prisma.organization.update({
      where: { id: org.id },
      data:  { mpInvoiceUrl: preference.init_point ?? null },
    });

    logger.info({ orgId: org.id, preferenceId: preference.id }, "[billing/checkout-mp-preference] created");
    trackCheckoutStarted(org.id, plan, price).catch(() => {});

    return NextResponse.json({ preferenceId: preference.id, price, amount: price, isBf: bfEligible });
  } catch (err: any) {
    logger.error({ err: err?.message }, "[billing/checkout-mp-preference] error");
    return NextResponse.json({ error: err?.message ?? "Erro ao criar preferência" }, { status: 502 });
  }
}

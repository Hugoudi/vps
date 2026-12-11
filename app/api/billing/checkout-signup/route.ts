/**
 * POST /api/billing/checkout-signup
 *
 * Endpoint PÚBLICO — cria preferência no Mercado Pago (Checkout Pro).
 * Retorna URL de pagamento para o usuário.
 * O usuário/org são criados DEPOIS do webhook confirmar pagamento.
 *
 * Body: { name, email, phone, password, orgName }
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { mpPreference, getMpBackUrls } from "@/lib/mercado-pago";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { trackCheckoutStarted } from "@/lib/funnel-db";

const BodySchema = z.object({
  name:     z.string().min(2).max(100),
  email:    z.string().email(),
  phone:    z.string().min(8).max(20).optional().default(""),
  password: z.string().min(8).max(100),
  orgName:  z.string().max(100).optional().default("Minha Empresa"),
});

// Profissional mensal — mesmo valor exibido na landing e em /config/plan.
const PLAN_VALUE = 197.00;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Dados inválidos." }, { status: 422 });
  }

  const { name, email, phone, password, orgName } = parsed.data;

  const passwordHash = await bcrypt.hash(password, 12);

  const existing = await prisma.user.findFirst({ where: { email } });
  if (existing) {
    return NextResponse.json(
      { error: "Já existe uma conta com este e-mail. Faça login." },
      { status: 409 }
    );
  }

  // Armazena dados sensíveis no banco (SignupToken) em vez de no external_reference
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h para pagar

  await prisma.signupToken.create({
    data: {
      token,
      expiresAt,
      data: JSON.parse(JSON.stringify({
        flow: "signup",
        userName: name,
        userPhone: phone,
        orgName,
        passwordHash,
        email,
        plan: "PROFESSIONAL",
      })),
    },
  });

  const backUrls = getMpBackUrls();

  try {
    const preference = await mpPreference.create({
      body: {
        items: [
          {
            id: "PROFESSIONAL_monthly_signup",
            title: "LiciteAgora — Profissional (Mensal)",
            quantity: 1,
            unit_price: PLAN_VALUE,
            currency_id: "BRL",
          },
        ],
        payer: {
          name,
          email,
        },
        payment_methods: {
          excluded_payment_types: [],
          installments: 1,
        },
        back_urls: backUrls,
        auto_return: "approved",
        external_reference: JSON.stringify({
          flow: "signup",
          signupToken: token,
        }),
        notification_url: `${process.env.NEXT_PUBLIC_APP_URL}/api/billing/webhook-mp`,
        statement_descriptor: "LICITEAGORA",
      },
    });

    logger.info({ email, preferenceId: preference.id }, "[checkout-signup] Mercado Pago preference created");
    // Tracking: checkout iniciado (sem org ainda — usa email)
    const { trackFunnelEvent } = await import("@/lib/funnel-db");
    trackFunnelEvent({
      stage: "conversion",
      event: "checkout:started",
      email,
      source: "checkout-signup",
      data: { plan: body.plan },
    }).catch(() => {});

    return NextResponse.json({
      url: preference.init_point,
      preferenceId: preference.id,
    });
  } catch (err: any) {
    logger.error({ error: err.message }, "[checkout-signup] erro ao criar pagamento Mercado Pago");
    return NextResponse.json({ error: "Erro ao iniciar checkout." }, { status: 500 });
  }
}

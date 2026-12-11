/**
 * POST /api/billing/subscribe
 *
 * Cria uma assinatura recorrente no Mercado Pago (PreApproval).
 * O usuário é cobrado automaticamente a cada mês/ano.
 *
 * Body: { plan: "PROFESSIONAL" | "EMPRESARIAL" | "PERSONALIZADO", period: "monthly" | "annual" }
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  mpPreApproval,
  getMpPlanPrice,
  getBfPrice,
  getMpPlanName,
  getMpPlanFrequency,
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

  const body = await req.json().catch(() => ({}));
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

  const bfPrice = getBfPrice(org, plan, period);
  const bfOk = bfPrice !== null;
  const price = bfPrice ?? getMpPlanPrice(plan, period);
  if (!price) {
    return NextResponse.json({ error: "Plano não configurado" }, { status: 503 });
  }

  const orgUser = org.user[0];
  const customerEmail = orgUser?.email ?? `financeiro+${org.id}@liciteagora.com.br`;
  const customerName = org.razaoSocial || org.name;
  const planName = getMpPlanName(plan, period);
  const backUrls = getMpBackUrls();
  const freq = getMpPlanFrequency(period);

  // Se já tem assinatura ativa, cancela antes de criar nova
  if (org.mpSubscriptionId) {
    try {
      await mpPreApproval.cancel({ id: org.mpSubscriptionId });
      logger.info({ orgId: org.id, oldSubscriptionId: org.mpSubscriptionId }, "[billing/subscribe] Cancelled old subscription before creating new one");
    } catch (err: any) {
      logger.warn({ err: err?.message, oldSubscriptionId: org.mpSubscriptionId }, "[billing/subscribe] Failed to cancel old subscription, proceeding anyway");
    }
  }

  try {
    const preApproval = await mpPreApproval.create({
      body: {
        reason: planName,
        external_reference: JSON.stringify({
          organizationId: org.id,
          plan,
          period,
          type: "subscription",
          bf: bfOk,
        }),
        payer_email: customerEmail,
        payer_name: customerName,
        back_url: backUrls.success,
        auto_recurring: {
          frequency: freq.frequency,
          frequency_type: freq.type,
          transaction_amount: price,
          currency_id: "BRL",
          // Trial ativo: primeira cobrança só quando o teste acabar — a copy
          // "experimente 7 dias, cartão só cobrado depois" vira verdade.
          // Sem trial (suspenso/expirado): cobra imediatamente.
          ...(org.status === "TRIAL" && org.trialEndsAt && org.trialEndsAt.getTime() > Date.now()
            ? { start_date: org.trialEndsAt.toISOString() }
            : {}),
        },
        notification_url: `${process.env.NEXT_PUBLIC_APP_URL}/api/billing/webhook-mp`,
        statement_descriptor: "LICITEAGORA",
      },
    });

    // NÃO grava `plan` aqui — o plano só muda quando o webhook confirmar a
    // assinatura (status "authorized"). Gravar antes trancava o retry: quem
    // abandonava o checkout via "plano atual" desabilitado em /config/plan.
    // mpSubscriptionId é gravado já: cancel e reconciliação dependem dele.
    await prisma.organization.update({
      where: { id: org.id },
      data: {
        mpInvoiceUrl: preApproval.init_point ?? null,
        mpSubscriptionId: preApproval.id,
      },
    });

    logger.info({ orgId: org.id, preApprovalId: preApproval.id }, "[billing/subscribe] PreApproval created");
    trackCheckoutStarted(org.id, plan, price).catch(() => {});

    return NextResponse.json({
      url: preApproval.init_point ?? `${process.env.NEXT_PUBLIC_APP_URL}/config/plan`,
      subscriptionId: preApproval.id,
    });
  } catch (err: any) {
    logger.error({ err: err?.message, orgId: org.id }, "[billing/subscribe] Mercado Pago error");
    return NextResponse.json(
      { error: `Erro ao criar assinatura: ${err?.message ?? "verifique as configurações do Mercado Pago."}` },
      { status: 502 }
    );
  }
}

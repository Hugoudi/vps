/**
 * POST /api/billing/process-mp-payment
 *
 * Recebe os dados do Payment Brick e processa o pagamento via Mercado Pago.
 * Ativa o plano imediatamente se aprovado.
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { mpPayment, getEffectivePrice, getBfPrice, isBfEligible } from "@/lib/mercado-pago";
import { logger } from "@/lib/logger";
import { invalidateOrgSessionCache } from "@/lib/org-cache";

const MAX_USERS_MAP: Record<string, number> = {
  PROFESSIONAL: 3, EMPRESARIAL: 10, PERSONALIZADO: 999999,
};
const MAX_BIDS_MAP: Record<string, number> = {
  PROFESSIONAL: 0, EMPRESARIAL: 0, PERSONALIZADO: 0,
};

export async function POST(req: NextRequest) {
  const [user, authErr] = await requirePermission("canAccessConfig");
  if (authErr) return authErr;

  const body = await req.json().catch(() => ({}));
  const { formData, plan, period } = body;

  if (!formData || !plan) {
    return NextResponse.json({ error: "Dados incompletos" }, { status: 422 });
  }

  const org = await prisma.organization.findUnique({
    where: { id: user.organizationId! },
    include: { user: { take: 1, select: { email: true, name: true } } },
  });
  if (!org) {
    return NextResponse.json({ error: "Organização não encontrada" }, { status: 404 });
  }

  const bfPrice = getBfPrice(org, plan, period === "annual" ? "annual" : "monthly");
  const bfOk = bfPrice !== null;
  const price = bfPrice ?? getEffectivePrice(user.email, plan, period === "annual" ? "annual" : "monthly");
  if (!price) {
    return NextResponse.json({ error: "Plano inválido" }, { status: 422 });
  }

  try {
    const payment = await mpPayment.create({
      body: {
        ...formData,
        transaction_amount: price,
        external_reference: JSON.stringify({
          organizationId: org.id,
          plan,
          period: period ?? "monthly",
          type: "brick_payment",
          bf: bfOk,
        }),
        notification_url: `${process.env.NEXT_PUBLIC_APP_URL}/api/billing/webhook-mp`,
        statement_descriptor: "LICITEAGORA",
      },
    });

    logger.info({ orgId: org.id, paymentId: payment.id, status: payment.status }, "[billing/process-mp-payment] Payment created");

    if (payment.status === "approved") {
      const VALID = ["PROFESSIONAL", "EMPRESARIAL", "PERSONALIZADO"];
      // Pagamento avulso = um período comprado — sem isso a org ficava
      // ACTIVE pra sempre com uma única cobrança.
      const now = new Date();
      const base = org.currentPeriodEnd && org.currentPeriodEnd > now ? org.currentPeriodEnd : now;
      const periodEnd = new Date(base);
      if (period === "annual") periodEnd.setFullYear(periodEnd.getFullYear() + 1);
      else periodEnd.setMonth(periodEnd.getMonth() + 1);
      await prisma.organization.update({
        where: { id: org.id },
        data: {
          status:    "ACTIVE",
          trialEndsAt: null,
          currentPeriodEnd: periodEnd,
          mpPaymentId: String(payment.id),
          ...(VALID.includes(plan) ? {
            plan,
            maxUsers: MAX_USERS_MAP[plan] ?? 1,
            maxBids:  MAX_BIDS_MAP[plan]  ?? 0,
          } : {}),
          ...(bfOk ? { bfPromo: true } : {}),
        },
      });

      // Sem isso o cliente que acabou de pagar seguia com status "suspensa"
      // cacheado por até 300s e era redirecionado de volta para /config/plan.
      await invalidateOrgSessionCache(org.id);

      await prisma.auditLog.create({
        data: {
          action:       "PAYMENT_RECEIVED",
          entityType:   "Organization",
          entityId:     org.id,
          organizationId: org.id,
          description:  `Pagamento aprovado via Brick: R$ ${payment.transaction_amount} (id ${payment.id})`,
        },
      });

      return NextResponse.json({ ok: true, status: "approved" });
    }

    if (payment.status === "pending" || payment.status === "in_process") {
      // Guarda o paymentId do Pix pendente — lookup de refund e reconcile.
      if (!org.mpPaymentId) {
        await prisma.organization.update({
          where: { id: org.id },
          data: { mpPaymentId: String(payment.id) },
        });
      }
      return NextResponse.json({
        ok:     true,
        status: payment.status,
        message: "Pagamento pendente. Você receberá uma confirmação por e-mail.",
        paymentId: String(payment.id),
        qr_code: payment.point_of_interaction?.transaction_data?.qr_code ?? null,
        qr_code_base64: payment.point_of_interaction?.transaction_data?.qr_code_base64 ?? null,
        ticket_url: payment.transaction_details?.external_resource_url ?? payment.point_of_interaction?.transaction_data?.ticket_url ?? null,
      });
    }

    return NextResponse.json({
      ok:    false,
      error: `Pagamento ${payment.status}. Tente novamente ou use outro método.`,
    });
  } catch (err: any) {
    logger.error({ err: err?.message, orgId: org.id }, "[billing/process-mp-payment] error");
    return NextResponse.json({ error: err?.message ?? "Erro ao processar pagamento" }, { status: 502 });
  }
}

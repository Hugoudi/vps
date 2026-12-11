/**
 * POST /api/billing/webhook-mp
 *
 * Recebe webhooks do Mercado Pago.
 * Eventos principais:
 *   payment.created / payment.updated — pagamento criado/atualizado
 *   subscription_authorized — assinatura aprovada
 *   subscription_cancelled — assinatura cancelada
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { validateMercadoPagoWebhookSignature, mpPayment, mpPreApproval, BF_PLANS } from "@/lib/mercado-pago";
import { trackCheckoutCompleted, trackSubscriptionCancelled } from "@/lib/funnel-db";
import { createOrgAndUserFromSignup } from "@/lib/signup-org";
import { sendPaymentConfirmedEmail, sendPaymentFailedEmail } from "@/lib/email";
import { invalidateOrgSessionCache } from "@/lib/org-cache";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const payload = await req.text();
  const signature = req.headers.get("x-signature") ?? "";
  const requestId = req.headers.get("x-request-id") ?? "";
  const secret = process.env.MP_WEBHOOK_SECRET ?? "";

  // MP envia data.id na query (?data.id=123) ou no body (event.data.id)
  let dataId: string | null = req.nextUrl.searchParams.get("data.id");
  if (!dataId) {
    try {
      const parsed = JSON.parse(payload);
      dataId = parsed?.data?.id != null ? String(parsed.data.id) : null;
    } catch { /* JSON inválido → 400 abaixo */ }
  }

  // Em produção, exige secret configurado e assinatura válida.
  if (process.env.NODE_ENV === "production") {
    if (!secret) {
      logger.error("[billing/webhook-mp] MP_WEBHOOK_SECRET ausente em produção");
      return NextResponse.json({ error: "Webhook não configurado" }, { status: 503 });
    }
    const isValid = validateMercadoPagoWebhookSignature(dataId, requestId, signature, secret);
    if (!isValid) {
      logger.warn("[billing/webhook-mp] Invalid signature");
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }
  }

  let event: any;
  try {
    event = JSON.parse(payload);
  } catch (e) {
    logger.error(e, "[billing/webhook-mp] Invalid JSON");
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const topic  = event.type   ?? "";
  const action = event.action ?? "";
  // Pagamentos chegam como action="payment.created". Assinaturas chegam como
  // type="subscription_preapproval" | "subscription_authorized_payment" com
  // action="created"/"updated" — NUNCA como "subscription.authorized" (o
  // switch antigo esperava nomes com ponto que o MP não envia: dead code).
  const eventType = action.includes(".") ? action : (topic || action || "unknown");
  const data = event.data ?? {};
  const paymentId = data.id ?? event.payment_id ?? null;

  logger.info({ eventType, paymentId }, "[billing/webhook-mp] Received");

  // Idempotência: se já processamos este evento, retorna ok sem reprocessar.
  // Chave composta: nos tópicos de assinatura o MP pode enviar id == data.id
  // (id do recurso, não da notificação) — sem action no sufixo, o evento
  // "updated"(authorized) seria descartado como duplicata do "created".
  const mpEventId = event.id != null
    ? `${event.id}:${topic}:${action}:${data.id ?? ""}`
    : null;
  if (mpEventId) {
    const existing = await prisma.mercadoPagoWebhookLog.findFirst({
      where: { mpEventId, status: "processed" },
      select: { id: true },
    });
    if (existing) {
      logger.info({ mpEventId }, "[billing/webhook-mp] Duplicate event, skipping");
      return NextResponse.json({ ok: true, duplicate: true });
    }
  }

  const logEntry = await prisma.mercadoPagoWebhookLog.create({
    data: {
      mpEventId: mpEventId,
      eventType,
      status: "processing",
      paymentId: paymentId ? String(paymentId) : null,
      payload: event,
    },
  });

  try {
    // Assinaturas: resolve pelo tópico (type), não pelo action.
    if (topic === "subscription_preapproval_plan") {
      // data.id aqui é o ID do PLANO, não de uma assinatura — não gerenciamos
      // planos, então só ignoramos (evitaria 404 em /preapproval/{planId}).
      await updateLogStatus(logEntry.id, "ignored", "Plan-level event, not a subscription");
      return NextResponse.json({ ok: true, ignored: true });
    }
    if (topic === "subscription_preapproval") {
      const subscriptionId = data.id ?? event.subscription_id ?? null;
      if (subscriptionId) {
        await handleSubscriptionUpdated(String(subscriptionId));
      }
      await updateLogStatus(logEntry.id, "processed");
      return NextResponse.json({ ok: true });
    }
    if (topic === "subscription_authorized_payment") {
      const apId = data.id ?? null;
      if (apId) {
        await handleAuthorizedPayment(String(apId));
      }
      await updateLogStatus(logEntry.id, "processed");
      return NextResponse.json({ ok: true });
    }

    switch (eventType) {
      case "payment.created":
      case "payment.updated": {
        if (!paymentId) {
          await updateLogStatus(logEntry.id, "ignored", "Missing payment id");
          return NextResponse.json({ ok: true, ignored: true });
        }
        await handlePaymentUpdated(Number(paymentId));
        break;
      }
      case "payment.refunded":
      case "payment.chargeback": {
        if (!paymentId) {
          await updateLogStatus(logEntry.id, "ignored", "Missing payment id");
          return NextResponse.json({ ok: true, ignored: true });
        }
        await handlePaymentRefunded(Number(paymentId));
        break;
      }
      default:
        logger.info({ eventType }, "[billing/webhook-mp] Event ignored");
        await updateLogStatus(logEntry.id, "ignored", "Event type not handled");
        return NextResponse.json({ ok: true, ignored: true });
    }

    await updateLogStatus(logEntry.id, "processed");
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    logger.error({ error: error.message, eventType }, "[billing/webhook-mp] Error processing event");
    await updateLogStatus(logEntry.id, "error", error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

async function handlePaymentUpdated(paymentId: number) {
  const payment = await mpPayment.get({ id: paymentId }).catch(() => null);
  if (!payment) {
    logger.warn({ paymentId }, "[billing/webhook-mp] Payment not found in MP");
    return;
  }

  const status = payment.status;
  const externalRef = payment.external_reference ?? "";
  let ref: any = {};
  try { ref = JSON.parse(externalRef); } catch { ref = {}; }

  const orgId = ref.organizationId ?? null;
  let org = orgId
    ? await prisma.organization.findUnique({ where: { id: orgId } })
    : await prisma.organization.findFirst({ where: { mpPaymentId: String(paymentId) } });

  // Fluxo de signup: cria a conta SOMENTE quando o pagamento está approved.
  // Antes criava no payment.created de qualquer status — um Pix gerado e
  // nunca pago criava org PROFESSIONAL ativa e gratuita pra sempre.
  if (!org && ref.flow === "signup" && ref.signupToken && status === "approved") {
    const signupToken = await prisma.signupToken.findUnique({
      where: { token: ref.signupToken },
    });
    if (!signupToken) {
      logger.warn({ paymentId, signupToken: ref.signupToken }, "[billing/webhook-mp] SignupToken not found");
      return;
    }
    const signupData = signupToken.data as any;
    org = await createOrgAndUserFromSignup(signupData, payment);
    // Marca token como usado
    await prisma.signupToken.update({
      where: { id: signupToken.id },
      data: { expiresAt: new Date() },
    });
  }

  if (!org) {
    // Sem org vinculada: loga e retorna 200. Lançar erro devolvia 500 e o MP
    // re-tentava agressivamente (pagamentos de outros produtos da conta,
    // health checks, lixo antigo) — tempestade de retries poluía o monitor.
    logger.warn({ paymentId, externalRef, status }, "[billing/webhook-mp] Payment without matching organization — ignored");
    return;
  }

  // Desfecho do pagamento no funil — server-side, não depende da aba do
  // checkout estar aberta (Pix compensando horas depois, cartão async).
  // Sem isso, abandono e tentativa-falha eram indistinguíveis.
  const FUNNEL_STATUS: Record<string, string> = {
    approved: "payment:approved",
    pending: "payment:pending",
    in_process: "payment:pending",
    authorized: "payment:pending",
    rejected: "payment:rejected",
    cancelled: "payment:rejected",
  };
  const funnelEvent = FUNNEL_STATUS[status];
  if (funnelEvent) {
    const jaExiste = await prisma.funnelEvent.findFirst({
      where: { event: funnelEvent, data: { path: ["paymentId"], equals: String(paymentId) } },
      select: { id: true },
    });
    if (!jaExiste) {
      const { trackFunnelEvent } = await import("@/lib/funnel-db");
      trackFunnelEvent({
        stage: "conversion",
        event: funnelEvent,
        organizationId: org.id,
        source: "mp_webhook",
        data: {
          paymentId: String(paymentId),
          amount: payment.transaction_amount,
          plan: ref.plan ?? org.plan,
        },
      }).catch(() => {});
    }
  }

  const MAX_USERS_MAP: Record<string, number> = {
    PROFESSIONAL: 3, EMPRESARIAL: 10, PERSONALIZADO: 999999,
  };
  const MAX_BIDS_MAP: Record<string, number> = {
    PROFESSIONAL: 0, EMPRESARIAL: 0, PERSONALIZADO: 0,
  };

  const rawPlan = (ref.plan ?? "").toUpperCase();
  const VALID = ["PROFESSIONAL", "EMPRESARIAL", "PERSONALIZADO"];

  if (status === "approved") {
    // O Brick aprova sincronamente (process-mp-payment já gravou o período)
    // e o MP ainda manda payment.created/updated approved — sem a guarda,
    // cada evento empilhava +1 mês: 1 pagamento virava 2-3 meses de acesso.
    const alreadyActivatedByThisPayment =
      org.mpPaymentId === String(paymentId) &&
      org.status === "ACTIVE" &&
      org.currentPeriodEnd != null;
    if (alreadyActivatedByThisPayment) {
      logger.info({ orgId: org.id, paymentId }, "[billing/webhook-mp] Payment already activated — skipping duplicate approved event");
      return;
    }
    // Pagamento avulso (Pix/boleto/cartão único) compra um PERÍODO, não uma
    // assinatura: sem currentPeriodEnd a org ficava ACTIVE pra sempre.
    // Renovação empilha a partir do fim do período vigente, não de agora.
    const now = new Date();
    const base = org.currentPeriodEnd && org.currentPeriodEnd > now ? org.currentPeriodEnd : now;
    const periodEnd = new Date(base);
    if (ref.period === "annual") periodEnd.setFullYear(periodEnd.getFullYear() + 1);
    else periodEnd.setMonth(periodEnd.getMonth() + 1);

    await prisma.organization.update({
      where: { id: org.id },
      data: {
        status: "ACTIVE",
        trialEndsAt: null,
        currentPeriodEnd: periodEnd,
        mpPaymentId: String(paymentId),
        mpInvoiceUrl: (payment as any).point_of_interaction?.transaction_data?.ticket_url ?? org.mpInvoiceUrl,
        ...(VALID.includes(rawPlan) ? {
          plan: rawPlan as any,
          maxUsers: MAX_USERS_MAP[rawPlan] ?? 1,
          maxBids: MAX_BIDS_MAP[rawPlan] ?? 0,
        } : {}),
        ...(ref.bf === true && BF_PLANS.has(rawPlan) ? { bfPromo: true } : {}),
      },
    });

    // Propaga a ativação na hora: o status cacheado (TTL 300s) manteria o
    // cliente recém-pagante preso no redirect para /config/plan.
    await invalidateOrgSessionCache(org.id);

    await prisma.auditLog.create({
      data: {
        action: "PAYMENT_RECEIVED",
        entityType: "Organization",
        entityId: org.id,
        organizationId: org.id,
        description: `Pagamento aprovado no Mercado Pago: R$ ${payment.transaction_amount} (id ${paymentId})`,
      },
    });

    logger.info({ orgId: org.id, paymentId }, "[billing/webhook-mp] Payment approved, plan activated");
    trackCheckoutCompleted(org.id, rawPlan, payment.transaction_amount, String(paymentId)).catch(() => {});

    // Confirmação de pagamento — transacional, nunca passa pelo gate de
    // marketing. Falha no email não pode quebrar a ativação da org.
    try {
      const user = await prisma.user.findFirst({
        where: { organizationId: org.id, isActive: true },
        select: { email: true, name: true },
      });
      if (user?.email) {
        const opportunitiesCount = await prisma.pncpNotification.count({
          where: { organizationId: org.id },
        }).catch(() => 0);
        const planLabels: Record<string, string> = {
          PROFESSIONAL: "Profissional",
          EMPRESARIAL: "Empresarial", PERSONALIZADO: "Personalizado",
        };
        await sendPaymentConfirmedEmail({
          to: user.email,
          name: user.name ?? "Cliente",
          planLabel: planLabels[rawPlan] ?? "seu plano",
          amountPaid: payment.transaction_amount ?? 0,
          opportunitiesCount,
        });
      }
    } catch (emailErr: any) {
      logger.error({ orgId: org.id, error: emailErr?.message }, "[billing/webhook-mp] payment-confirmation email failed");
    }
  } else if (status === "refunded" || status === "charged_back") {
    // Reembolso/chargeback chega como payment.updated com status refunded/
    // charged_back — os cases payment.refunded/payment.chargeback nunca são
    // disparados pelo MP.
    await prisma.organization.update({
      where: { id: org.id },
      data: { status: "SUSPENDED" },
    });
    await prisma.auditLog.create({
      data: {
        action: "PAYMENT_REFUNDED",
        entityType: "Organization",
        entityId: org.id,
        organizationId: org.id,
        description: `Pagamento ${status === "charged_back" ? "estornado (chargeback)" : "reembolsado"} no Mercado Pago: id ${paymentId}`,
      },
    });
    logger.info({ orgId: org.id, paymentId, status }, "[billing/webhook-mp] Payment refunded/chargeback, org suspended");
  } else if (["cancelled", "rejected"].includes(status ?? "")) {
    await prisma.auditLog.create({
      data: {
        action: "PAYMENT_CANCELLED",
        entityType: "Organization",
        entityId: org.id,
        organizationId: org.id,
        description: `Pagamento cancelado/rejeitado no Mercado Pago: id ${paymentId}`,
      },
    });
    logger.info({ orgId: org.id, paymentId, status }, "[billing/webhook-mp] Payment cancelled/rejected");
  } else {
    logger.info({ orgId: org.id, paymentId, status }, "[billing/webhook-mp] Payment status not final");
  }
}

async function handleSubscriptionUpdated(subscriptionId: string) {
  const sub = await mpPreApproval.get({ id: subscriptionId }).catch(() => null);
  if (!sub) {
    logger.warn({ subscriptionId }, "[billing/webhook-mp] PreApproval not found in MP");
    return;
  }

  // Resolve a org: primeiro por mpSubscriptionId (gravado no subscribe),
  // senão pelo external_reference do preapproval.
  let org = await prisma.organization.findFirst({ where: { mpSubscriptionId: subscriptionId } });
  let ref: any = {};
  try { ref = JSON.parse(sub.external_reference ?? ""); } catch { ref = {}; }
  if (!org && ref.organizationId) {
    org = await prisma.organization.findUnique({ where: { id: ref.organizationId } });
  }
  if (!org) {
    logger.warn({ subscriptionId }, "[billing/webhook-mp] Organization not found by subscription");
    return;
  }

  const subStatus = (sub.status ?? "").toLowerCase();

  if (subStatus === "cancelled") {
    await handleSubscriptionCancelled(subscriptionId);
    return;
  }
  // Dunning: assinatura pausada no MP = cobrança recusada (cartão sem
  // limite, expirado). Se a org está ACTIVE, suspende — senão ela fica
  // pagando "nunca" e usando pra sempre.
  if (subStatus === "paused" && org.status === "ACTIVE") {
    await prisma.organization.update({
      where: { id: org.id },
      data: { status: "SUSPENDED" },
    });
    await prisma.auditLog.create({
      data: {
        action: "PAYMENT_OVERDUE",
        entityType: "Organization",
        entityId: org.id,
        organizationId: org.id,
        description: `Assinatura pausada no MP (cobrança recusada): ${subscriptionId}`,
      },
    }).catch(() => {});
    logger.warn({ orgId: org.id, subscriptionId }, "[billing/webhook-mp] Subscription paused — org suspended (dunning)");
    // Avisa o cliente: suspender calado é churn garantido num caso que
    // costuma ser só cartão vencido.
    try {
      const u = await prisma.user.findFirst({
        where: { organizationId: org.id, isActive: true },
        select: { email: true, name: true },
      });
      if (u?.email) {
        await sendPaymentFailedEmail({
          to: u.email,
          name: u.name ?? "Cliente",
          planLabel: String(org.plan ?? "seu plano"),
        });
      }
    } catch (e: any) {
      logger.error({ orgId: org.id, error: e?.message }, "[billing/webhook-mp] dunning email failed");
    }
    return;
  }
  // Só "authorized" ativa — pending/paused não provam método de pagamento
  // válido. A primeira cobrança pode estar agendada (start_date = fim do
  // trial), mas o cartão já foi validado pelo MP nesse estado.
  if (subStatus !== "authorized") {
    logger.info({ orgId: org.id, subscriptionId, subStatus }, "[billing/webhook-mp] Subscription status not actionable");
    return;
  }

  const rawPlan = (ref.plan ?? "").toUpperCase();
  const VALID = ["PROFESSIONAL", "EMPRESARIAL", "PERSONALIZADO"];
  const MAX_USERS_MAP: Record<string, number> = {
    PROFESSIONAL: 3, EMPRESARIAL: 10, PERSONALIZADO: 999999,
  };
  const MAX_BIDS_MAP: Record<string, number> = {
    PROFESSIONAL: 0, EMPRESARIAL: 0, PERSONALIZADO: 0,
  };

  await prisma.organization.update({
    where: { id: org.id },
    data: {
      status: "ACTIVE",
      trialEndsAt: null,
      mpSubscriptionId: subscriptionId,
      ...(VALID.includes(rawPlan) ? {
        plan: rawPlan as any,
        maxUsers: MAX_USERS_MAP[rawPlan] ?? 1,
        maxBids: MAX_BIDS_MAP[rawPlan] ?? 0,
      } : {}),
    },
  });
  await invalidateOrgSessionCache(org.id);
  await prisma.auditLog.create({
    data: {
      action: "SUBSCRIPTION_CREATED",
      entityType: "Organization",
      entityId: org.id,
      organizationId: org.id,
      description: `Assinatura autorizada no Mercado Pago: ${subscriptionId} (plano ${rawPlan || "atual"})`,
    },
  });
  logger.info({ orgId: org.id, subscriptionId }, "[billing/webhook-mp] Subscription authorized, org activated");
}

// Cobrança de assinatura (authorized_payment): localiza o preapproval pai
// para ativar a org e, quando houver payment gerado, roteia para o fluxo
// normal de pagamento (approved/pending/refunded).
async function handleAuthorizedPayment(authorizedPaymentId: string) {
  const ap = await mpApiGet(`/authorized_payments/${authorizedPaymentId}`).catch(() => null);
  if (!ap) {
    logger.warn({ authorizedPaymentId }, "[billing/webhook-mp] authorized_payment not found in MP");
    return;
  }
  const preapprovalId = ap.preapproval_id != null ? String(ap.preapproval_id) : null;
  if (preapprovalId) {
    await handleSubscriptionUpdated(preapprovalId);
  }
  const paymentId = ap.payment?.id ?? ap.payment_id ?? null;
  if (paymentId) {
    await handlePaymentUpdated(Number(paymentId));
  }
}

// Endpoints sem SDK: authorized_payments não tem client dedicado.
async function mpApiGet(path: string) {
  const res = await fetch(`https://api.mercadopago.com${path}`, {
    headers: { Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN ?? ""}` },
  });
  if (!res.ok) throw new Error(`MP GET ${path} -> ${res.status}`);
  return res.json();
}

async function handleSubscriptionCancelled(subscriptionId: string) {
  const org = await prisma.organization.findFirst({ where: { mpSubscriptionId: subscriptionId } });
  if (!org) return;
  await prisma.organization.update({
    where: { id: org.id },
    data: { status: "CANCELLED" },
  });
  await prisma.auditLog.create({
    data: {
      action: "SUBSCRIPTION_CANCELED",
      entityType: "Organization",
      entityId: org.id,
      organizationId: org.id,
      description: `Assinatura cancelada no Mercado Pago: ${subscriptionId}`,
    },
  });
  logger.info({ orgId: org.id, subscriptionId }, "[billing/webhook-mp] Subscription cancelled");
  trackSubscriptionCancelled(org.id).catch(() => {});
}

async function handlePaymentRefunded(paymentId: number) {
  const org = await prisma.organization.findFirst({ where: { mpPaymentId: String(paymentId) } });
  if (!org) {
    logger.warn({ paymentId }, "[billing/webhook-mp] Refund: Organization not found");
    return;
  }
  await prisma.organization.update({
    where: { id: org.id },
    data: { status: "SUSPENDED" },
  });
  await prisma.auditLog.create({
    data: {
      action: "PAYMENT_REFUNDED",
      entityType: "Organization",
      entityId: org.id,
      organizationId: org.id,
      description: `Pagamento reembolsado/chargeback no Mercado Pago: id ${paymentId}`,
    },
  });
  logger.info({ orgId: org.id, paymentId }, "[billing/webhook-mp] Payment refunded, org suspended");
}

async function updateLogStatus(id: string, status: string, errorMessage?: string) {
  await prisma.mercadoPagoWebhookLog.update({
    where: { id },
    data: { status, errorMessage },
  });
}

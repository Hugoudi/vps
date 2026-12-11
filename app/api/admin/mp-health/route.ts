/**
 * GET /api/admin/mp-health
 *
 * Monitora a saúde da comunicação com Mercado Pago:
 * - Valida token (GET /users/me)
 * - Testa criação de preferência (POST /checkout/preferences)
 * - Testa criação de assinatura (POST /preapproval)
 * - Lista métodos de pagamento disponíveis
 * - Verifica webhooks recentes no banco
 * - Verifica configurações de ambiente
 */

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";

const MP_API = "https://api.mercadopago.com";

async function mpFetch(path: string, method = "GET", body?: any) {
  const token = process.env.MP_ACCESS_TOKEN ?? "";
  const start = Date.now();
  try {
    const res = await fetch(`${MP_API}${path}`, {
      method,
      headers: {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data, latencyMs: Date.now() - start };
  } catch (err: any) {
    return { status: 0, data: { error: err.message }, latencyMs: Date.now() - start };
  }
}

export async function GET() {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const token = process.env.MP_ACCESS_TOKEN ?? "";
  const webhookSecret = process.env.MP_WEBHOOK_SECRET ?? "";
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";

  const checks: any[] = [];
  let overall = "healthy";

  // ─── 1. Configuração de ambiente ──────────────────────────────────────
  const envChecks = {
    hasToken: !!token,
    tokenType: token.startsWith("TEST-") ? "sandbox" : token.startsWith("APP_USR-") ? "production" : "unknown",
    hasWebhookSecret: !!webhookSecret,
    hasAppUrl: !!appUrl,
    appUrl,
  };

  checks.push({
    name: "Configuração de Ambiente",
    key: "env",
    status: envChecks.hasToken && envChecks.hasWebhookSecret ? "ok" : envChecks.hasToken ? "warn" : "error",
    details: envChecks,
    message: !envChecks.hasToken
      ? "MP_ACCESS_TOKEN não configurado"
      : !envChecks.hasWebhookSecret
      ? "MP_WEBHOOK_SECRET não configurado (webhooks não serão validados)"
      : `Token ${envChecks.tokenType}, webhook secret configurado`,
  });

  if (!envChecks.hasToken) {
    overall = "critical";
    return NextResponse.json({ overall, checks, env: envChecks });
  }

  // ─── 2. Validar token (GET /users/me) ─────────────────────────────────
  const me = await mpFetch("/users/me");
  checks.push({
    name: "Token válido (GET /users/me)",
    key: "token",
    status: me.status === 200 ? "ok" : "error",
    latencyMs: me.latencyMs,
    details: {
      userId: me.data.id,
      nickname: me.data.nickname,
      siteId: me.data.site_id,
    },
    message: me.status === 200
      ? `Conectado como ${me.data.nickname ?? me.data.id}`
      : `Erro ${me.status}: ${me.data.message ?? "token inválido"}`,
  });
  if (me.status !== 200) overall = "critical";

  // ─── 3. Métodos de pagamento (GET /v1/payment_methods) ────────────────
  const methods = await mpFetch("/v1/payment_methods");
  const methodList = Array.isArray(methods.data) ? methods.data : [];
  const pix = methodList.find((m: any) => m.id === "pix");
  const boleto = methodList.find((m: any) => m.id === "bolbradesco");

  checks.push({
    name: "Métodos de Pagamento (GET /v1/payment_methods)",
    key: "methods",
    status: methods.status === 200 ? "ok" : "error",
    latencyMs: methods.latencyMs,
    details: {
      total: methodList.length,
      pix: !!pix,
      boleto: !!boleto,
      methodIds: methodList.map((m: any) => m.id).slice(0, 10),
    },
    message: methods.status === 200
      ? `${methodList.length} métodos disponíveis${pix ? " (PIX ✅)" : " (PIX ❌)"}${boleto ? " (Boleto ✅)" : " (Boleto ❌)"}`
      : `Erro ${methods.status}`,
  });
  if (methods.status !== 200 && overall === "healthy") overall = "degraded";

  // ─── 4. Testar criação de preferência (POST /checkout/preferences) ────
  const baseUrl = appUrl.replace(/\/$/, "") || "https://liciteagora.com.br";
  const pref = await mpFetch("/checkout/preferences", "POST", {
    items: [{
      id: "health_check",
      title: "Health Check — LiciteAgora",
      quantity: 1,
      unit_price: 1,
      currency_id: "BRL",
    }],
    payer: { name: "Health Check", email: "health@liciteagora.com.br" },
    back_urls: {
      success: `${baseUrl}/config/plan?status=approved`,
      pending: `${baseUrl}/config/plan?status=pending`,
      failure: `${baseUrl}/config/plan?status=failure`,
    },
    auto_return: "approved",
    external_reference: JSON.stringify({ type: "health_check" }),
    notification_url: `${baseUrl}/api/billing/webhook-mp`,
    statement_descriptor: "LICITEAGORA",
  });

  checks.push({
    name: "Criar Preferência (POST /checkout/preferences)",
    key: "preference",
    status: pref.status === 201 || pref.status === 200 ? "ok" : "error",
    latencyMs: pref.latencyMs,
    details: {
      preferenceId: pref.data.id,
      hasInitPoint: !!pref.data.init_point,
      hasSandbox: !!pref.data.sandbox_init_point,
      error: pref.status >= 400 ? pref.data : undefined,
    },
    message: pref.status === 201 || pref.status === 200
      ? "Preferência criada com sucesso"
      : `Erro ${pref.status}: ${pref.data.message ?? JSON.stringify(pref.data).substring(0, 100)}`,
  });
  if (pref.status >= 400 && overall !== "critical") overall = "degraded";

  // ─── 5. Testar criação de assinatura (POST /preapproval) ──────────────
  const sub = await mpFetch("/preapproval", "POST", {
    reason: "Health Check — LiciteAgora",
    external_reference: JSON.stringify({ type: "health_check" }),
    payer_email: "health@liciteagora.com.br",
    back_url: `${baseUrl}/config/plan`,
    auto_recurring: {
      frequency: 1,
      frequency_type: "months",
      transaction_amount: 1,
      currency_id: "BRL",
    },
    notification_url: `${baseUrl}/api/billing/webhook-mp`,
    statement_descriptor: "LICITEAGORA",
  });

  checks.push({
    name: "Criar Assinatura (POST /preapproval)",
    key: "subscription",
    status: sub.status === 201 || sub.status === 200 ? "ok" : "error",
    latencyMs: sub.latencyMs,
    details: {
      subscriptionId: sub.data.id,
      hasInitPoint: !!sub.data.init_point,
      error: sub.status >= 400 ? sub.data : undefined,
    },
    message: sub.status === 201 || sub.status === 200
      ? "Assinatura criada com sucesso"
      : `Erro ${sub.status}: ${sub.data.message ?? JSON.stringify(sub.data).substring(0, 100)}`,
  });
  if (sub.status >= 400 && overall !== "critical") overall = "degraded";

  // ─── 6. Webhooks recentes no banco ────────────────────────────────────
  try {
    const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [totalWebhooks, errorWebhooks, recentWebhooks] = await Promise.all([
      prisma.mercadoPagoWebhookLog.count({ where: { receivedAt: { gte: last24h } } }),
      prisma.mercadoPagoWebhookLog.count({ where: { receivedAt: { gte: last24h }, status: "error" } }),
      prisma.mercadoPagoWebhookLog.findMany({
        orderBy: { receivedAt: "desc" },
        take: 5,
        select: {
          id: true,
          mpEventId: true,
          eventType: true,
          status: true,
          paymentId: true,
          errorMessage: true,
          receivedAt: true,
        },
      }),
    ]);

    checks.push({
      name: "Webhooks recebidos (últimas 24h)",
      key: "webhooks",
      status: errorWebhooks > 0 ? "warn" : totalWebhooks > 0 ? "ok" : "info",
      details: {
        total24h: totalWebhooks,
        errors24h: errorWebhooks,
        recent: recentWebhooks,
      },
      message: totalWebhooks === 0
        ? "Nenhum webhook recebido nas últimas 24h"
        : `${totalWebhooks} webhook(s) nas 24h${errorWebhooks > 0 ? `, ${errorWebhooks} com erro` : ""}`,
    });
    if (errorWebhooks > 0 && overall === "healthy") overall = "degraded";
  } catch (dbErr: any) {
    checks.push({
      name: "Webhooks recebidos (últimas 24h)",
      key: "webhooks",
      status: "error",
      details: {},
      message: `Erro ao consultar banco: ${dbErr.message}`,
    });
    if (overall === "healthy") overall = "degraded";
  }

  // ─── 7. Organizações com problemas de pagamento ───────────────────────
  try {
    const [suspended, cancelled, expiredTrials] = await Promise.all([
      prisma.organization.count({ where: { status: "SUSPENDED" } }),
      prisma.organization.count({ where: { status: "CANCELLED" } }),
      prisma.organization.count({
        where: {
          status: "TRIAL",
          trialEndsAt: { lt: new Date() },
        },
      }),
    ]);

    checks.push({
      name: "Status de Organizações",
      key: "orgs",
      status: expiredTrials > 0 ? "warn" : "ok",
      details: { suspended, cancelled, expiredTrials },
      message: `${suspended} suspensa(s), ${cancelled} cancelada(s), ${expiredTrials} trial(s) expirado(s)`,
    });
  } catch {
    // ignore
  }

  return NextResponse.json({
    overall,
    timestamp: new Date().toISOString(),
    checks,
    env: envChecks,
  });
}

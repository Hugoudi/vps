/**
 * Simulação do ciclo completo de pagamento — TESTE DE LÓGICA
 *
 * Testa as funções de validação e fluxo sem precisar de banco de dados.
 * Valida: assinatura, cancelamento, reembolso, idempotência, webhook signature.
 *
 * Uso: npx tsx scripts/simulate-payment-logic.ts
 */

import { createHmac, randomBytes, timingSafeEqual } from "crypto";

// ─── Webhook signature validation (mirror of lib/mercado-pago.ts) ───────────

function validateWebhookSignature(payload: string, signatureHeader: string, secret: string): boolean {
  if (!secret || !signatureHeader) return false;
  try {
    const parts = signatureHeader.split(",");
    let ts = "";
    let v1 = "";
    for (const part of parts) {
      const [key, value] = part.trim().split("=");
      if (key === "ts") ts = value;
      if (key === "v1") v1 = value;
    }
    if (!ts || !v1) return false;
    const manifest = `${ts}.${payload}`;
    const hmac = createHmac("sha256", secret).update(manifest, "utf8").digest("hex");
    const a = Buffer.from(hmac, "hex");
    const b = Buffer.from(v1, "hex");
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

// ─── Simulated org state ────────────────────────────────────────────────────

type OrgStatus = "TRIAL" | "ACTIVE" | "SUSPENDED" | "CANCELLED";

interface SimOrg {
  id: string;
  name: string;
  status: OrgStatus;
  plan: string;
  mpSubscriptionId: string | null;
  mpPaymentId: string | null;
  trialEndsAt: Date | null;
}

const processedEvents = new Set<string>();
const webhookLogs: { eventId: string; eventType: string; status: string }[] = [];
const auditLogs: { action: string; description: string }[] = [];

function createOrg(): SimOrg {
  return {
    id: "org_test_001",
    name: "Empresa Teste",
    status: "TRIAL",
    plan: "FREE",
    mpSubscriptionId: null,
    mpPaymentId: null,
    trialEndsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  };
}

// ─── Simulated webhook handlers (mirror of webhook-mp/route.ts) ─────────────

function handlePaymentUpdated(org: SimOrg, paymentId: number, status: string): SimOrg {
  if (status === "approved") {
    org.status = "ACTIVE";
    org.plan = "PROFESSIONAL";
    org.trialEndsAt = null;
    org.mpPaymentId = String(paymentId);
    auditLogs.push({ action: "PAYMENT_RECEIVED", description: `Pagamento aprovado: ${paymentId}` });
  } else if (status === "cancelled" || status === "rejected") {
    org.status = "CANCELLED";
    auditLogs.push({ action: "PAYMENT_CANCELLED", description: `Pagamento cancelado: ${paymentId}` });
  }
  return org;
}

function handleSubscriptionUpdated(org: SimOrg, subscriptionId: string): SimOrg {
  org.status = "ACTIVE";
  org.trialEndsAt = null;
  org.mpSubscriptionId = subscriptionId;
  return org;
}

function handleSubscriptionCancelled(org: SimOrg, subscriptionId: string): SimOrg {
  org.status = "CANCELLED";
  auditLogs.push({ action: "SUBSCRIPTION_CANCELED", description: `Assinatura cancelada: ${subscriptionId}` });
  return org;
}

function handlePaymentRefunded(org: SimOrg, paymentId: number): SimOrg {
  org.status = "SUSPENDED";
  auditLogs.push({ action: "PAYMENT_REFUNDED", description: `Pagamento reembolsado: ${paymentId}` });
  return org;
}

function processWebhook(org: SimOrg, event: any): { ok: boolean; duplicate: boolean; ignored: boolean } {
  const eventType = event.type ?? "unknown";
  const data = event.data ?? {};
  const paymentId = data.id ?? null;

  // Idempotency check
  if (event.id && processedEvents.has(event.id)) {
    return { ok: true, duplicate: true, ignored: false };
  }

  webhookLogs.push({ eventId: event.id, eventType, status: "processing" });

  switch (eventType) {
    case "payment.created":
    case "payment.updated": {
      if (!paymentId) {
        return { ok: true, duplicate: false, ignored: true };
      }
      // Simulate MP payment status
      const mpStatus = event._simulatedStatus ?? "approved";
      handlePaymentUpdated(org, Number(paymentId), mpStatus);
      break;
    }
    case "subscription.authorized":
    case "subscription.updated": {
      const subId = data.id ?? null;
      if (subId) handleSubscriptionUpdated(org, String(subId));
      break;
    }
    case "subscription.cancelled": {
      const subId = data.id ?? null;
      if (subId) handleSubscriptionCancelled(org, String(subId));
      break;
    }
    case "payment.refunded":
    case "payment.chargeback": {
      if (!paymentId) {
        return { ok: true, duplicate: false, ignored: true };
      }
      handlePaymentRefunded(org, Number(paymentId));
      break;
    }
    default:
      return { ok: true, duplicate: false, ignored: true };
  }

  if (event.id) processedEvents.add(event.id);
  // Update log status
  const log = webhookLogs.find((l) => l.eventId === event.id);
  if (log) log.status = "processed";

  return { ok: true, duplicate: false, ignored: false };
}

// ─── Simulated subscribe (mirror of billing/subscribe/route.ts) ─────────────

function subscribe(org: SimOrg, plan: string, period: string): SimOrg {
  // Cancel old subscription if exists
  if (org.mpSubscriptionId) {
    // Would call mpPreApproval.cancel({ id: org.mpSubscriptionId })
    auditLogs.push({ action: "SUBSCRIPTION_CANCELED", description: `Assinatura antiga cancelada: ${org.mpSubscriptionId}` });
  }
  // Create new subscription
  const newSubId = `sub_${Date.now()}`;
  org.mpSubscriptionId = newSubId;
  org.plan = plan;
  // Status will be set to ACTIVE when webhook arrives
  return org;
}

// ─── Simulated cancel (mirror of billing/cancel/route.ts) ───────────────────

function cancelSubscription(org: SimOrg): SimOrg {
  if (org.mpSubscriptionId) {
    // Would call mpPreApproval.cancel({ id: org.mpSubscriptionId })
  }
  org.status = "CANCELLED";
  org.mpSubscriptionId = null;
  auditLogs.push({ action: "SUBSCRIPTION_CANCELED", description: "Assinatura cancelada pelo usuário" });
  return org;
}

// ─── Test runner ────────────────────────────────────────────────────────────

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string) {
  if (condition) {
    console.log(`  ✅ ${message}`);
    passed++;
  } else {
    console.log(`  ❌ ${message}`);
    failed++;
  }
}

async function main() {
  console.log("\n" + "=".repeat(70));
  console.log("  SIMULAÇÃO DO CICLO COMPLETO DE PAGAMENTO — MERCADO PAGO");
  console.log("=".repeat(70) + "\n");

  // ─── TEST 1: Webhook Signature Validation ─────────────────────────────
  console.log("─".repeat(70));
  console.log("[TEST 1] Validação de assinatura do webhook");
  console.log("─".repeat(70));

  const secret = "test-secret-123";
  const payload = JSON.stringify({ type: "payment.updated", data: { id: 12345 } });
  const ts = String(Math.floor(Date.now() / 1000));
  const manifest = `${ts}.${payload}`;
  const validHmac = createHmac("sha256", secret).update(manifest, "utf8").digest("hex");
  const validSignature = `ts=${ts},v1=${validHmac}`;

  assert(validateWebhookSignature(payload, validSignature, secret) === true, "Assinatura válida deve passar");
  assert(validateWebhookSignature(payload, "ts=123,v1=abc", secret) === false, "Assinatura inválida deve falhar");
  assert(validateWebhookSignature(payload, "", secret) === false, "Assinatura vazia deve falhar");
  assert(validateWebhookSignature(payload, validSignature, "") === false, "Secret vazio deve falhar");
  assert(validateWebhookSignature(payload, "invalid-format", secret) === false, "Formato inválido deve falhar");

  // ─── TEST 2: Trial → Subscription → Active ───────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[TEST 2] Trial → Assinatura → ACTIVE");
  console.log("─".repeat(70));

  let org = createOrg();
  assert(org.status === "TRIAL", "Org começa em TRIAL");
  assert(org.plan === "FREE", "Org começa no plano FREE");
  assert(org.trialEndsAt !== null, "Trial tem data de expiração");

  // User subscribes
  org = subscribe(org, "PROFESSIONAL", "monthly");
  assert(org.mpSubscriptionId !== null, "Subscribe cria mpSubscriptionId");
  assert(org.plan === "PROFESSIONAL", "Plano atualizado para PROFESSIONAL");

  // MP sends subscription.authorized webhook
  const event1 = {
    id: `evt_${Date.now()}_1`,
    type: "subscription.authorized",
    data: { id: org.mpSubscriptionId },
  };
  const res1 = processWebhook(org, event1);
  assert(res1.ok === true, "Webhook subscription.authorized processado");
  assert(org.status === "ACTIVE", "Org ativada após subscription.authorized");
  assert(org.trialEndsAt === null, "Trial removido após ativação");

  // ─── TEST 3: Idempotency ──────────────────────────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[TEST 3] Idempotência — reenvio de webhook");
  console.log("─".repeat(70));

  const res2 = processWebhook(org, event1);
  assert(res2.duplicate === true, "Webhook duplicado retorna duplicate=true");
  assert(res2.ignored === false, "Webhook duplicado não é ignorado");

  // ─── TEST 4: Cancel subscription via webhook ──────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[TEST 4] Cancelamento via webhook subscription.cancelled");
  console.log("─".repeat(70));

  const event3 = {
    id: `evt_${Date.now()}_3`,
    type: "subscription.cancelled",
    data: { id: org.mpSubscriptionId },
  };
  const res3 = processWebhook(org, event3);
  assert(res3.ok === true, "Webhook subscription.cancelled processado");
  assert(org.status === "CANCELLED", "Org fica CANCELLED após subscription.cancelled");
  assert(org.mpSubscriptionId !== null, "mpSubscriptionId preservado (não limpo)");

  // ─── TEST 5: Cancel via API (user-initiated) ──────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[TEST 5] Cancelamento via API (usuário clica cancelar)");
  console.log("─".repeat(70));

  // Reset org to ACTIVE with subscription
  org = createOrg();
  org = subscribe(org, "PROFESSIONAL", "monthly");
  org.status = "ACTIVE";

  org = cancelSubscription(org);
  assert(org.status === "CANCELLED", "Org fica CANCELLED após cancel via API");
  assert(org.mpSubscriptionId === null, "mpSubscriptionId limpo após cancel via API");

  // ─── TEST 6: Cancel without subscription (one-time payment) ───────────
  console.log("\n" + "─".repeat(70));
  console.log("[TEST 6] Cancelamento sem assinatura (pagamento único)");
  console.log("─".repeat(70));

  org = createOrg();
  org.status = "ACTIVE";
  org.mpSubscriptionId = null; // One-time payment, no subscription
  org.mpPaymentId = "123456789";

  org = cancelSubscription(org);
  assert(org.status === "CANCELLED", "Cancel funciona mesmo sem mpSubscriptionId");

  // ─── TEST 7: Re-subscribe after cancellation ──────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[TEST 7] Re-assinatura após cancelamento");
  console.log("─".repeat(70));

  org.status = "CANCELLED";
  org.mpSubscriptionId = "old_sub_123";

  org = subscribe(org, "EMPRESARIAL", "annual");
  assert(org.mpSubscriptionId !== "old_sub_123", "Assinatura antiga é substituída");
  assert(org.plan === "EMPRESARIAL", "Plano atualizado para EMPRESARIAL");

  // Webhook activates new subscription
  const event7 = {
    id: `evt_${Date.now()}_7`,
    type: "subscription.updated",
    data: { id: org.mpSubscriptionId },
  };
  processWebhook(org, event7);
  assert(org.status === "ACTIVE", "Org reativada após re-assinatura");

  // ─── TEST 8: Payment refunded → SUSPENDED ─────────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[TEST 8] Reembolso → SUSPENDED");
  console.log("─".repeat(70));

  org = createOrg();
  org.status = "ACTIVE";
  org.mpPaymentId = "987654321";

  const event8 = {
    id: `evt_${Date.now()}_8`,
    type: "payment.refunded",
    data: { id: 987654321 },
  };
  const res8 = processWebhook(org, event8);
  assert(res8.ok === true, "Webhook payment.refunded processado");
  assert((org.status as OrgStatus) === "SUSPENDED", "Org fica SUSPENDED após reembolso");

  // ─── TEST 9: Unknown event ignored ────────────────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[TEST 9] Evento desconhecido é ignorado");
  console.log("─".repeat(70));

  org = createOrg();
  const event9 = {
    id: `evt_${Date.now()}_9`,
    type: "merchant_order.created",
    data: { id: 12345 },
  };
  const res9 = processWebhook(org, event9);
  assert(res9.ignored === true, "Evento desconhecido retorna ignored=true");
  assert(org.status === "TRIAL", "Estado da org não muda com evento ignorado");

  // ─── TEST 10: Trial expiry flow ───────────────────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[TEST 10] Fluxo de expiração de trial");
  console.log("─".repeat(70));

  org = createOrg();
  org.trialEndsAt = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000); // Expired yesterday

  // Simulate cron job: trial expired → SUSPENDED
  if (org.status === "TRIAL" && org.trialEndsAt && org.trialEndsAt < new Date()) {
    org.status = "SUSPENDED";
  }
  assert(org.status === "SUSPENDED", "Trial expirado → SUSPENDED via cron");

  // User can still access /config/plan (public path)
  // User sees banner "Sua conta está suspensa"
  // User subscribes → webhook activates → ACTIVE
  org = subscribe(org, "PROFESSIONAL", "monthly");
  const event10 = {
    id: `evt_${Date.now()}_10`,
    type: "subscription.authorized",
    data: { id: org.mpSubscriptionId },
  };
  processWebhook(org, event10);
  assert(org.status === "ACTIVE", "Org reativada após assinatura pós-suspensão");

  // ─── TEST 11: Full lifecycle ──────────────────────────────────────────
  console.log("\n" + "─".repeat(70));
  console.log("[TEST 11] Ciclo completo: Signup → Trial → Assina → Cancela → Re-assina");
  console.log("─".repeat(70));

  org = createOrg();
  console.log(`  1. Signup: status=${org.status}, plan=${org.plan}, trial=${org.trialEndsAt ? "7d" : "null"}`);
  assert(org.status === "TRIAL", "Signup cria org em TRIAL");

  // Trial expires
  org.trialEndsAt = new Date(Date.now() - 1000);
  if (org.status === "TRIAL" && org.trialEndsAt < new Date()) org.status = "SUSPENDED";
  console.log(`  2. Trial expira: status=${org.status}`);
  assert(org.status === "SUSPENDED", "Trial expirado vira SUSPENDED");

  // User subscribes
  org = subscribe(org, "PROFESSIONAL", "monthly");
  processWebhook(org, { id: "evt_full_1", type: "subscription.authorized", data: { id: org.mpSubscriptionId } });
  console.log(`  3. Assina PROFESSIONAL: status=${org.status}, plan=${org.plan}`);
  assert(org.status === "ACTIVE" && org.plan === "PROFESSIONAL", "Assinatura ativa org");

  // User cancels
  org = cancelSubscription(org);
  console.log(`  4. Cancela: status=${org.status}`);
  assert(org.status === "CANCELLED", "Cancelamento funciona");

  // User re-subscribes
  org = subscribe(org, "EMPRESARIAL", "annual");
  processWebhook(org, { id: "evt_full_2", type: "subscription.authorized", data: { id: org.mpSubscriptionId } });
  console.log(`  5. Re-assina EMPRESARIAL: status=${org.status}, plan=${org.plan}`);
  assert(org.status === "ACTIVE" && org.plan === "EMPRESARIAL", "Re-assinatura ativa org com novo plano");

  // ─── SUMMARY ──────────────────────────────────────────────────────────
  console.log("\n" + "=".repeat(70));
  console.log("  RESUMO DA SIMULAÇÃO");
  console.log("=".repeat(70));
  console.log(`\n  Testes passados: ${passed}`);
  console.log(`  Testes falhados: ${failed}`);
  console.log(`  WebhookLogs criados: ${webhookLogs.length}`);
  console.log(`  AuditLogs criados: ${auditLogs.length}`);
  console.log(`  Eventos processados (únicos): ${processedEvents.size}`);

  console.log("\n  Audit Logs:");
  for (const log of auditLogs) {
    console.log(`    • ${log.action}: ${log.description}`);
  }

  console.log("\n  Webhook Logs:");
  for (const log of webhookLogs) {
    console.log(`    • ${log.eventId} | ${log.eventType} | ${log.status}`);
  }

  if (failed === 0) {
    console.log("\n  🎉 TODOS OS TESTES PASSARAM!");
  } else {
    console.log(`\n  ⚠️ ${failed} TESTE(S) FALHARAM — revise acima.`);
  }
  console.log("\n" + "=".repeat(70) + "\n");
}

main().catch(console.error);

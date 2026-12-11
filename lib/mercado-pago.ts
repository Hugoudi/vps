/**
 * Integração com Mercado Pago.
 *
 * Variáveis de ambiente:
 *   MP_ACCESS_TOKEN      — Access Token de produção
 *   MP_WEBHOOK_SECRET    — secret para validar assinatura de webhooks (opcional)
 *   NEXT_PUBLIC_APP_URL  — URL base do app para callbacks
 */

import { MercadoPagoConfig, Customer, Payment, PreApproval, PreApprovalPlan, Preference } from "mercadopago";

const accessToken = process.env.MP_ACCESS_TOKEN ?? "";
const client = new MercadoPagoConfig({ accessToken });

export const mpCustomer = new Customer(client);
export const mpPayment = new Payment(client);
export const mpPreApproval = new PreApproval(client);
export const mpPreApprovalPlan = new PreApprovalPlan(client);
export const mpPreference = new Preference(client);

export type MpBillingPeriod = "monthly" | "annual";

export const PLAN_PRICES: Record<string, { monthly: number; annual: number }> = {
  PROFESSIONAL:  { monthly: 197, annual: 1884 },  // R$ 157/mês equivalente
  EMPRESARIAL:   { monthly: 397, annual: 3804 },  // R$ 317/mês equivalente
  PERSONALIZADO: { monthly: 797, annual: 7644 },  // R$ 637/mês equivalente
};

export const PLAN_NAMES: Record<string, string> = {
  PROFESSIONAL:  "LiciteAgora — Profissional",
  EMPRESARIAL:   "LiciteAgora — Empresarial",
  PERSONALIZADO: "LiciteAgora — Personalizado",
};

/** Preços da promoção Black Friday (R$97/mês ou R$780/ano, 10 leituras IA/mês) */
export const BF_PRICES = { monthly: 97, annual: 780 };
export const BF_PLANS = new Set(["PROFESSIONAL", "EMPRESARIAL"]);
/** Promoção válida até 30/11 do ano corrente */
export function bfPromoActive(now: Date = new Date()): boolean {
  const end = new Date(now.getFullYear(), 10, 30, 23, 59, 59, 999);
  return now <= end;
}
export function isBfEligible(org: { bfPromo?: boolean | null; status?: string | null }, now: Date = new Date()): boolean {
  return org.status !== "ACTIVE" && bfPromoActive(now);
}
/** Preço BF ou null se o plano/org não for elegível — use para marcar external_reference.bf */
export function getBfPrice(org: { bfPromo?: boolean | null; status?: string | null }, plan: string, period: MpBillingPeriod, now: Date = new Date()): number | null {
  if (!isBfEligible(org, now) || !BF_PLANS.has(plan)) return null;
  return BF_PRICES[period];
}

export function getMpPlanPrice(plan: string, period: MpBillingPeriod, bfEligible = false): number {
  if (bfEligible && BF_PLANS.has(plan)) return BF_PRICES[period];
  return PLAN_PRICES[plan]?.[period] ?? PLAN_PRICES[plan]?.monthly ?? 0;
}

// Teste de pagamento real com R$1: só vale para o e-mail exato em MP_TEST_AMOUNT_EMAIL.
// Sem a env definida, o preço é sempre o da tabela. Remover a env após o teste.
export function getEffectivePrice(email: string | null | undefined, plan: string, period: MpBillingPeriod, bfEligible = false): number {
  const testEmail = process.env.MP_TEST_AMOUNT_EMAIL?.trim().toLowerCase();
  if (testEmail && email && email.trim().toLowerCase() === testEmail) return 1;
  return getMpPlanPrice(plan, period, bfEligible);
}

export function getMpPlanName(plan: string, period: MpBillingPeriod): string {
  const suffix = period === "annual" ? " (Anual)" : " (Mensal)";
  return (PLAN_NAMES[plan] ?? "LiciteAgora") + suffix;
}

export function mpAmount(price: number): number {
  return Math.round(price * 100); // Mercado Pago usa centavos
}

export function getMpBackUrls(): { success: string; failure: string; pending: string } {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "https://www.liciteagora.com.br").replace(/\/$/, "");
  return {
    success: `${base}/config/plan?payment=success`,
    failure: `${base}/config/plan?payment=cancel`,
    pending: `${base}/config/plan?payment=pending`,
  };
}

export const SUBSCRIPTION_FREQUENCIES: Record<string, { type: string; frequency: number }> = {
  monthly: { type: "months", frequency: 1 },
  annual:  { type: "months", frequency: 12 },
};

export function getMpPlanFrequency(period: MpBillingPeriod): { type: string; frequency: number } {
  return SUBSCRIPTION_FREQUENCIES[period] ?? SUBSCRIPTION_FREQUENCIES.monthly;
}

/**
 * Valida assinatura de webhook do Mercado Pago.
 * O header x-signature vem no formato "ts=1234567890,v1=hex_hash".
 * Referência: https://www.mercadopago.com.br/developers/pt/docs/your-integrations/webhooks/webhooks-react
 */
export function validateMercadoPagoWebhookSignature(dataId: string | null, requestId: string, signatureHeader: string, secret: string): boolean {
  if (!secret || !signatureHeader) return false;
  try {
    const crypto = require("crypto");
    // Parse ts=...,v1=... do header
    const parts = signatureHeader.split(",");
    let ts = "";
    let v1 = "";
    for (const part of parts) {
      const [key, value] = part.trim().split("=");
      if (key === "ts") ts = value;
      if (key === "v1") v1 = value;
    }
    if (!ts || !v1 || !requestId) return false;
    // Manifest oficial MP: "id:{data.id};request-id:{x-request-id};ts:{ts};"
    // data.id alfanumérico deve ser minúsculo (doc MP)
    const manifest = `id:${(dataId ?? "").toLowerCase()};request-id:${requestId};ts:${ts};`;
    const hmac = crypto.createHmac("sha256", secret).update(manifest, "utf8").digest("hex");
    // Comparação segura (timing-safe)
    const a = Buffer.from(hmac, "hex");
    const b = Buffer.from(v1, "hex");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

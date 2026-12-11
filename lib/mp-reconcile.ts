/**
 * Reconciliação Mercado Pago — chão garantido contra "pagou e não ativou".
 *
 * O webhook é o fast path; se ele falhar (rede, deploy, tipo de evento
 * não tratado, secret rotacionado), esta rotina consulta a API do MP e
 * ativa qualquer org cujo pagamento aprovado ainda não refletiu no banco.
 *
 * Usada por:
 *   - POST /api/cron/mp-reconcile  (1×/dia, todas as orgs)
 *   - POST /api/billing/sync-payment (on-demand, org da sessão — dispara
 *     quando o usuário volta do checkout com ?payment=success|pending)
 */
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { trackCheckoutCompleted } from "@/lib/funnel-db";
import { createOrgAndUserFromSignup } from "@/lib/signup-org";
import { invalidateOrgSessionCache } from "@/lib/org-cache";

const MP_API = "https://api.mercadopago.com";

const MAX_USERS_MAP: Record<string, number> = {
  PROFESSIONAL: 3, EMPRESARIAL: 10, PERSONALIZADO: 999999,
};
const MAX_BIDS_MAP: Record<string, number> = {
  PROFESSIONAL: 0, EMPRESARIAL: 0, PERSONALIZADO: 0,
};
const VALID_PLANS = ["PROFESSIONAL", "EMPRESARIAL", "PERSONALIZADO"];

interface MpPaymentRow {
  id: number;
  status: string;
  transaction_amount?: number;
  external_reference?: string;
  payer?: { id?: number; email?: string };
  date_created?: string;
  point_of_interaction?: { transaction_data?: { ticket_url?: string } };
}

interface MpPreapprovalRow {
  id: string;
  status: string;
  external_reference?: string;
}

export interface ReconcileResult {
  ok: boolean;
  checked: number;
  reconciled: string[];   // orgIds ativados
  orphans: { paymentId: number; reason: string }[]; // pagos sem org ligada
  error?: string;
}

/**
 * Busca pagamentos aprovados no MP nos últimos `days` dias e ativa orgs
 * que ainda não estão ACTIVE. Se `orgId` é passado, reconcilia só ela.
 */
export async function reconcileMpPayments(opts: { days?: number; orgId?: string } = {}): Promise<ReconcileResult> {
  const { days = 7, orgId } = opts;
  const token = process.env.MP_ACCESS_TOKEN;
  if (!token || token.length < 20) {
    return { ok: false, checked: 0, reconciled: [], orphans: [], error: "MP_ACCESS_TOKEN ausente" };
  }

  const begin = new Date(Date.now() - days * 24 * 3600e3).toISOString();
  const payments: MpPaymentRow[] = [];

  // Pagina até 3 páginas de 100 — cobre picos sem varrer a conta inteira
  for (let offset = 0; offset < 300; offset += 100) {
    const url = `${MP_API}/v1/payments/search?status=approved&begin_date=${encodeURIComponent(begin)}&end_date=NOW&limit=100&offset=${offset}&sort=date_created&criteria=desc`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
    if (!res || !res.ok) {
      return { ok: false, checked: 0, reconciled: [], orphans: [], error: `MP search HTTP ${res?.status}` };
    }
    const json = await res.json().catch(() => ({}));
    const page: MpPaymentRow[] = json.results ?? [];
    payments.push(...page);
    if (page.length < 100) break;
    // Se só interessa uma org e já achamos pagamento dela, para cedo
    if (orgId && payments.some((p) => {
      try { return JSON.parse(p.external_reference ?? "")?.organizationId === orgId; }
      catch { return false; }
    })) break;
  }

  const result: ReconcileResult = { ok: true, checked: 0, reconciled: [], orphans: [] };

  for (const pay of payments) {
    let ref: any = {};
    try { ref = JSON.parse(pay.external_reference ?? ""); } catch { ref = {}; }
    const refOrgId = ref.organizationId ?? null;

    // Pagamento de signup (org ainda não existe): se o webhook perdeu,
    // o cliente pagou e ficou sem conta — pior versão do bug. Recria aqui.
    if (!refOrgId && ref.flow === "signup" && ref.signupToken) {
      if (orgId) continue; // sync-payment é por org — signup não tem orgId
      result.checked++;
      const token = await prisma.signupToken.findUnique({ where: { token: ref.signupToken } });
      if (!token) {
        result.orphans.push({ paymentId: pay.id, reason: "signupToken não encontrado" });
        continue;
      }
      // Idempotência: se o usuário já existe, o webhook já criou a conta
      // (createOrgAndUserFromSignup também checa internamente).
      const userJaExiste = await prisma.user.findFirst({ where: { email: (token.data as any)?.email } });
      if (userJaExiste) continue;

      const newOrg = await createOrgAndUserFromSignup(token.data, pay);
      await prisma.signupToken.update({
        where: { id: token.id },
        data: { expiresAt: new Date() },
      }).catch(() => {});
      if (newOrg) {
        logger.warn({ orgId: newOrg.id, paymentId: pay.id }, "[mp-reconcile] Conta de signup criada via reconciliação — webhook perdido");
        result.reconciled.push(newOrg.id);
      }
      continue;
    }

    // Sem vínculo com org: ignora (pagamentos fora do fluxo do app)
    if (!refOrgId) continue;
    if (orgId && refOrgId !== orgId) continue;
    result.checked++;

    const org = await prisma.organization.findUnique({ where: { id: refOrgId } });
    if (!org) {
      result.orphans.push({ paymentId: pay.id, reason: "organizationId não encontrado" });
      continue;
    }
    // ACTIVE = já ativado pelo webhook. CANCELLED = cliente pediu cancel —
    // reativar aqui desfaria a decisão (e o MP pode ainda estar cobrando).
    if (org.status === "ACTIVE" || org.status === "CANCELLED") continue;

    // Pagou e não está ativa → corrige agora
    const rawPlan = String(ref.plan ?? "").toUpperCase();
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
        mpPaymentId: String(pay.id),
        mpInvoiceUrl: pay.point_of_interaction?.transaction_data?.ticket_url ?? org.mpInvoiceUrl,
        ...(VALID_PLANS.includes(rawPlan) ? {
          plan: rawPlan as any,
          maxUsers: MAX_USERS_MAP[rawPlan] ?? 1,
          maxBids: MAX_BIDS_MAP[rawPlan] ?? 0,
        } : {}),
      },
    });
    await invalidateOrgSessionCache(org.id);
    await prisma.auditLog.create({
      data: {
        action: "PAYMENT_RECEIVED",
        entityType: "Organization",
        entityId: org.id,
        organizationId: org.id,
        description: `Pagamento reconciliado (webhook não refletiu): R$ ${pay.transaction_amount} (id ${pay.id})`,
      },
    }).catch(() => {});
    trackCheckoutCompleted(org.id, rawPlan || org.plan, pay.transaction_amount ?? 0, String(pay.id)).catch(() => {});
    logger.warn({ orgId: org.id, paymentId: pay.id }, "[mp-reconcile] Org ativada via reconciliação — webhook não refletiu");
    result.reconciled.push(org.id);
  }

  // ── Assinaturas (preapproval) ─────────────────────────────────────────
  // Uma autorização de assinatura NÃO é um payment — não aparece na busca
  // acima. Se o webhook subscription_preapproval(authorized) se perdeu
  // (rede, deploy, evento descartado), a org fica TRIAL/SUSPENDED com
  // cartão válido e cobrança agendada — o cenário exato que o reconcile
  // existe pra cobrir. Varre as autorizadas e ativa quem ainda não refletiu.
  for (let offset = 0; offset < 300; offset += 100) {
    const url = `${MP_API}/preapproval/search?status=authorized&limit=100&offset=${offset}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
    if (!res || !res.ok) {
      logger.warn({ status: res?.status }, "[mp-reconcile] preapproval search falhou — pulando etapa de assinaturas");
      break; // não derruba o reconcile inteiro por causa da etapa nova
    }
    const json = await res.json().catch(() => ({}));
    const subs: MpPreapprovalRow[] = json.results ?? [];
    if (subs.length === 0) break;

    let foundTarget = false;
    for (const sub of subs) {
      let ref: any = {};
      try { ref = JSON.parse(sub.external_reference ?? ""); } catch { ref = {}; }
      const refOrgId = ref.organizationId ?? null;
      if (!refOrgId) continue;
      if (orgId && refOrgId !== orgId) continue;
      foundTarget = true;
      result.checked++;

      const org = await prisma.organization.findUnique({ where: { id: refOrgId } });
      // CANCELLED: o cliente pediu cancel — se o cancel falhou no MP remoto
      // a sub continua "authorized" lá; reativar aqui manteria a cobrança.
      if (!org || org.status === "ACTIVE" || org.status === "CANCELLED") continue;

      const rawPlan = String(ref.plan ?? "").toUpperCase();
      await prisma.organization.update({
        where: { id: org.id },
        data: {
          status: "ACTIVE",
          trialEndsAt: null,
          mpSubscriptionId: String(sub.id),
          ...(VALID_PLANS.includes(rawPlan) ? {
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
          description: `Assinatura reconciliada (webhook não refletiu): ${sub.id} (plano ${rawPlan || "atual"})`,
        },
      }).catch(() => {});
      trackCheckoutCompleted(org.id, rawPlan || org.plan, 0, String(sub.id)).catch(() => {});
      logger.warn({ orgId: org.id, subscriptionId: sub.id }, "[mp-reconcile] Org ativada via reconciliação de assinatura — webhook não refletiu");
      result.reconciled.push(org.id);
    }

    if (subs.length < 100) break;
    if (orgId && foundTarget) break; // sync-payment por org: achou, pode parar
  }

  return result;
}

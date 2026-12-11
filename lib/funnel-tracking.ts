/**
 * Tracking de funil de conversão - Email → Homologação → Cadastro → Onboarding → Ativação → Conversão → Retenção
 *
 * Eventos rastreados:
 *
 *  Aquisição (email → landing → signup):
 *   - email:sent              - Email de prospecção disparado
 *   - email:delivered         - Webhook: entrega confirmada
 *   - email:opened            - Webhook: email aberto
 *   - email:clicked           - Webhook: link clicado
 *   - email:bounced           - Webhook: bounce (hard/soft)
 *   - email:complaint         - Webhook: marcado como spam
 *   - landing:loaded_from_email - Página de homologação carregada vinda de email
 *   - homologation:view       - Usuário viu página de homologação
 *   - homologation:signup_click - Clicou em "Receber alertas" (CTA da landing)
 *   - signup_token:generated  - Token opaco gerado para o lead
 *   - signup:start            - Entrou na página de signup
 *   - signup:abandoned        - Saiu do signup sem completar
 *   - signup:complete         - Cadastro finalizado com sucesso
 *
 *  Ativação (onboarding):
 *   - onboarding:started      - /welcome começou o wizard
 *   - onboarding:completed    - /welcome terminou o wizard
 *   - first_alert_created     - Primeiro alerta/keyword configurado
 *   - first_opportunity_found - Primeira licitação compatível encontrada
 *   - first_notification_sent - Primeiro alerta enviado ao usuário
 *   - first_notification_opened - Primeiro alerta aberto pelo usuário
 *
 *  Conversão:
 *   - trial:started           - Trial de 7 dias iniciado
 *   - checkout:started        - Usuário abriu checkout
 *   - checkout:completed      - Pagamento aprovado
 *   - checkout:abandoned      - Saiu do checkout sem pagar
 *   - trial:expired           - Trial expirou sem converter
 *   - trial:converted         - Trial converteu para pago
 *
 *  Retenção:
 *   - weekly_summary_sent     - Email semanal de resumo enviado
 *   - weekly_summary_opened   - Email semanal aberto
 *   - competitor_won_alert    - "Você perdeu" — concorrente ganhou contrato
 *   - upsell_shown            - Sugestão de upgrade exibida
 *   - upsell_converted        - Upgrade realizado
 *   - reactivation_email_sent - Email de win-back enviado
 *   - reactivated             - Usuário reativou após churn
 *
 *  Descadastro:
 *   - opt_out                 - Usuário descadastrou
 *   - bounce                  - Email voltou (hard)
 *   - complaint               - Marcado como spam
 *
 * Uso: trackFunnel(event, { orgao, cnpj, valor, ... })
 */

import { captureEvent } from "./monitoring";

type FunnelEvent =
  // Aquisição
  | "email:sent"
  | "email:delivered"
  | "email:opened"
  | "email:clicked"
  | "email:bounced"
  | "email:complaint"
  | "landing:loaded_from_email"
  | "homologation:view"
  | "homologation:signup_click"
  | "signup_token:generated"
  | "signup:start"
  | "signup:abandoned"
  | "signup:complete"
  // Ativação
  | "onboarding:started"
  | "onboarding:completed"
  | "first_alert_created"
  | "first_opportunity_found"
  | "first_notification_sent"
  | "first_notification_opened"
  // Conversão
  | "trial:started"
  | "checkout:started"
  | "checkout:completed"
  | "checkout:abandoned"
  | "trial:expired"
  | "trial:converted"
  // Retenção
  | "weekly_summary_sent"
  | "weekly_summary_opened"
  | "competitor_won_alert"
  | "upsell_shown"
  | "upsell_converted"
  | "reactivation_email_sent"
  | "reactivated"
  // Descadastro
  | "opt_out"
  | "bounce"
  | "complaint"
  // Legado (mantém compatibilidade)
  | "dashboard:first_view";

export interface FunnelData {
  orgao?: string;
  uf?: string;
  cnpjOrgao?: string;
  cnpjFornecedor?: string;
  valor?: number;
  pncp?: string;
  compraKey?: string;
  diasRestantes?: number;
  source?: string;
  campaign?: string;
  campaignId?: string;
  hasBidAuto?: boolean;
  // Campos adicionais para eventos novos
  email?: string;
  messageId?: string;
  plan?: string;
  period?: "monthly" | "annual";
  keyword?: string;
  orgaoCount?: number;
  opportunitiesCount?: number;
  competitorName?: string;
  competitorCnpj?: string;
  daysSinceSignup?: number;
  churnReason?: string;
  // signup:error — falha de submit na /convite
  status?: number;
  reason?: string;
}

/**
 * Tracka evento do funil
 */
// Eventos que marcam a sessão como prioridade no Clarity (replays dessas
// sessões sobem no ranking de "sessões importantes" do dashboard).
const CLARITY_UPGRADE_EVENTS = new Set([
  "signup:complete",
  "checkout:started",
  "checkout:completed",
  "trial:converted",
]);

// Espelha eventos de funil no Clarity: cada evento vira "custom event"
// filtrável no dashboard (replay de quem chegou ao checkout, cadastrou,
// abandonou etc). Silencioso — Clarity nunca pode quebrar o tracking.
function clarityEvent(event: string): void {
  try {
    const cl = (window as any).clarity;
    if (typeof cl === "function") {
      cl("event", event);
      if (CLARITY_UPGRADE_EVENTS.has(event)) cl("upgrade", event);
    }
  } catch {}
}

export function trackFunnel(event: FunnelEvent, data?: FunnelData): void {
  const eventData = {
    ...data,
    timestamp: new Date().toISOString(),
    url: typeof window !== "undefined" ? window.location.href : undefined,
    referrer: typeof document !== "undefined" ? document.referrer : undefined,
  };

  // Registra evento de funil
  captureEvent(`funnel:${event}`, eventData);
  clarityEvent(event);

  // Log local para debug
  if (process.env.NODE_ENV === "development") {
    console.log(`[FUNNEL] ${event}`, eventData);
  }

  // Também envia para Vercel Analytics (se disponível)
  if (typeof window !== "undefined" && (window as any).va) {
    (window as any).va(event, eventData);
  }
}

// ── Helpers de aquisição ──────────────────────────────────────────────────────

export function trackHomologationView(data: FunnelData): void {
  trackFunnel("homologation:view", data);
}

export function trackHomologationSignupClick(data: FunnelData): void {
  trackFunnel("homologation:signup_click", data);
}

export function trackSignupStart(data: FunnelData): void {
  trackFunnel("signup:start", data);
}

export function trackSignupComplete(data: FunnelData & { hasBidAuto: boolean }): void {
  trackFunnel("signup:complete", data);
}

export function trackSignupAbandoned(data: FunnelData): void {
  trackFunnel("signup:abandoned", data);
}

// ── Helpers de ativação ───────────────────────────────────────────────────────

export function trackOnboardingStarted(data: FunnelData): void {
  trackFunnel("onboarding:started", data);
}

export function trackOnboardingCompleted(data: FunnelData): void {
  trackFunnel("onboarding:completed", data);
}

export function trackFirstAlertCreated(data: FunnelData): void {
  trackFunnel("first_alert_created", data);
}

export function trackFirstOpportunityFound(data: FunnelData): void {
  trackFunnel("first_opportunity_found", data);
}

// ── Helpers de conversão ──────────────────────────────────────────────────────

export function trackTrialStarted(data: FunnelData): void {
  trackFunnel("trial:started", data);
}

export function trackCheckoutStarted(data: FunnelData): void {
  trackFunnel("checkout:started", data);
}

export function trackCheckoutCompleted(data: FunnelData): void {
  trackFunnel("checkout:completed", data);
}

export function trackCheckoutAbandoned(data: FunnelData): void {
  trackFunnel("checkout:abandoned", data);
}

export function trackTrialExpired(data: FunnelData): void {
  trackFunnel("trial:expired", data);
}

export function trackTrialConverted(data: FunnelData): void {
  trackFunnel("trial:converted", data);
}

// ── Helpers de retenção ───────────────────────────────────────────────────────

export function trackWeeklySummarySent(data: FunnelData): void {
  trackFunnel("weekly_summary_sent", data);
}

export function trackCompetitorWonAlert(data: FunnelData): void {
  trackFunnel("competitor_won_alert", data);
}

export function trackUpsellShown(data: FunnelData): void {
  trackFunnel("upsell_shown", data);
}

export function trackUpsellConverted(data: FunnelData): void {
  trackFunnel("upsell_converted", data);
}

export function trackReactivationEmailSent(data: FunnelData): void {
  trackFunnel("reactivation_email_sent", data);
}

export function trackReactivated(data: FunnelData): void {
  trackFunnel("reactivated", data);
}

// ── Helper legado ─────────────────────────────────────────────────────────────

export function trackDashboardFirstView(data: FunnelData): void {
  trackFunnel("dashboard:first_view", data);
}

// ── Telemetria de produto (usuário autenticado) ───────────────────────────────
// Vai para /api/funnel/activity — resolve sessão server-side e grava com
// userId/organizationId, alimentando a jornada individual em /admin/funnel.
// Silencioso por design: falha de tracking nunca pode quebrar a UX.

export function trackActivity(event: string, data?: Record<string, unknown>): void {
  if (typeof window === "undefined") return;
  clarityEvent(event);
  fetch("/api/funnel/activity", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event, data: data ?? {} }),
  }).catch(() => {});
}

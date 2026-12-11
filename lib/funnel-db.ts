/**
 * lib/funnel-db.ts
 *
 * Persistência de eventos do funil de conversão no banco de dados.
 * Substitui o log-only de lib/funnel-tracking.ts por persistência real,
 * permitindo consultas de atribuição, coortes e jornada individual.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";

export type FunnelStage = "acquisition" | "activation" | "conversion" | "retention" | "churn";

export interface FunnelEventInput {
  stage: FunnelStage;
  event: string;
  organizationId?: string;
  userId?: string;
  email?: string;
  sessionId?: string;
  campaignId?: string;
  source?: string;
  medium?: string;
  utmCampaign?: string;
  utmContent?: string;
  data?: Record<string, unknown>;
}

// Emails claramente de teste/QA/e2e — não poluem o funil com signups fake.
const TEST_EMAIL_RE = /(^qa[._-])|(@exemplo)|(@example)|teste_prod|probe_|e2e[-_]|liciteagora-test|invalido\.test/i;

function isTestEmail(email?: string | null): boolean {
  return !!email && TEST_EMAIL_RE.test(email);
}

/**
 * Registra um evento do funil no banco de dados.
 * Não lança erro — falha silenciosamente para não quebrar fluxos de usuário.
 */
export async function trackFunnelEvent(input: FunnelEventInput): Promise<void> {
  if (isTestEmail(input.email)) return;
  const buildData = (withCampaign: boolean) => ({
    stage: input.stage,
    event: input.event,
    organizationId: input.organizationId ?? null,
    userId: input.userId ?? null,
    email: input.email ?? null,
    sessionId: input.sessionId ?? null,
    campaignId: withCampaign ? input.campaignId ?? null : null,
    source: input.source ?? null,
    medium: input.medium ?? null,
    utmCampaign: input.utmCampaign ?? null,
    utmContent: input.utmContent ?? null,
    data: input.data ? input.data as Prisma.InputJsonValue : undefined,
  });
  try {
    await prisma.funnelEvent.create({ data: buildData(true) });
  } catch (e: any) {
    // FK violation em campaignId ou organizationId — tenta novamente sem a FK problemática
    if (input.campaignId && /foreign key|campaignId/i.test(e.message ?? "")) {
      logger.warn({ err: e.message, event: input.event, campaignId: input.campaignId }, "[funnel-db] FK campaignId inválida — retrying sem campaignId");
      try {
        await prisma.funnelEvent.create({ data: buildData(false) });
        return;
      } catch (e2: any) {
        logger.error({ err: e2.message, event: input.event }, "[funnel-db] Failed to track event (retry without campaignId)");
        return;
      }
    }
    if (input.organizationId && /foreign key|organizationId/i.test(e.message ?? "")) {
      logger.warn({ err: e.message, event: input.event, organizationId: input.organizationId }, "[funnel-db] FK organizationId inválida — retrying sem organizationId");
      try {
        await prisma.funnelEvent.create({ data: { ...buildData(true), organizationId: null } });
        return;
      } catch (e2: any) {
        logger.error({ err: e2.message, event: input.event }, "[funnel-db] Failed to track event (retry without organizationId)");
        return;
      }
    }
    logger.warn({ err: e.message, event: input.event }, "[funnel-db] Failed to track event");
  }
}

/**
 * Registra múltiplos eventos em batch (para importação histórica ou webhooks).
 */
export async function trackFunnelEvents(inputs: FunnelEventInput[]): Promise<void> {
  const valid = inputs.filter((input) => !isTestEmail(input.email));
  if (valid.length === 0) return;
  try {
    await prisma.funnelEvent.createMany({
      data: valid.map((input) => ({
        stage: input.stage,
        event: input.event,
        organizationId: input.organizationId ?? null,
        userId: input.userId ?? null,
        email: input.email ?? null,
        sessionId: input.sessionId ?? null,
        campaignId: input.campaignId ?? null,
        source: input.source ?? null,
        medium: input.medium ?? null,
        utmCampaign: input.utmCampaign ?? null,
        utmContent: input.utmContent ?? null,
        data: input.data ? input.data as Prisma.InputJsonValue : undefined,
      })),
    });
  } catch (e: any) {
    logger.warn({ err: e.message, count: inputs.length }, "[funnel-db] Failed to batch track");
  }
}

// ── Helpers de alto nível ─────────────────────────────────────────────────────

/** Email de prospecção enviado */
export async function trackEmailSent(opts: {
  email: string;
  campaignId?: string;
  messageId?: string;
  subject?: string;
  cnpjFornecedor?: string;
  nomeEmpresa?: string;
  signupToken?: string;
  source?: string;
}): Promise<void> {
  await trackFunnelEvent({
    stage: "acquisition",
    event: "email:sent",
    email: opts.email,
    campaignId: opts.campaignId,
    source: opts.source ?? "outreach-pncp",
    medium: "email",
    data: {
      messageId: opts.messageId,
      subject: opts.subject,
      cnpjFornecedor: opts.cnpjFornecedor,
      nomeEmpresa: opts.nomeEmpresa,
      signupToken: opts.signupToken,
    },
  });
  if (opts.campaignId) {
    await prisma.campaign.update({
      where: { id: opts.campaignId },
      data: { emailsSent: { increment: 1 } },
    }).catch(() => {});
  }
}

/** Webhook: email entregue */
export async function trackEmailDelivered(email: string, messageId?: string): Promise<void> {
  await trackFunnelEvent({
    stage: "acquisition",
    event: "email:delivered",
    email,
    data: { messageId },
  });
}

// Classificação de visitante — gravada em data.visitorKind para o
// relatório excluir scanner/self das métricas de conversão.
// Shape completo em lib/visitor.ts (VisitorInfo); aqui só o kind é exigido.
export interface VisitorTag {
  kind: "human" | "scanner" | "self";
}

function visitorData(visitor?: VisitorTag): Record<string, unknown> {
  return visitor
    ? { visitorKind: visitor.kind, visitor: visitor as unknown as Record<string, unknown> }
    : {};
}

/** Webhook: email aberto */
export async function trackEmailOpened(email: string, messageId?: string, visitor?: VisitorTag): Promise<void> {
  await trackFunnelEvent({
    stage: "acquisition",
    event: "email:opened",
    email,
    data: { messageId, ...visitorData(visitor) },
  });
  // Incrementa campaign counter se encontrar o email:sent original
  const sentEvent = await prisma.funnelEvent.findFirst({
    where: { email, event: "email:sent", campaignId: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { campaignId: true },
  });
  if (sentEvent?.campaignId) {
    await prisma.campaign.update({
      where: { id: sentEvent.campaignId },
      data: { emailsOpened: { increment: 1 } },
    }).catch(() => {});
  }
}

/** Webhook: link clicado */
export async function trackEmailClicked(email: string, messageId?: string, url?: string, visitor?: VisitorTag): Promise<void> {
  await trackFunnelEvent({
    stage: "acquisition",
    event: "email:clicked",
    email,
    data: { messageId, url, ...visitorData(visitor) },
  });
  const sentEvent = await prisma.funnelEvent.findFirst({
    where: { email, event: "email:sent", campaignId: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { campaignId: true },
  });
  if (sentEvent?.campaignId) {
    await prisma.campaign.update({
      where: { id: sentEvent.campaignId },
      data: { emailsClicked: { increment: 1 } },
    }).catch(() => {});
  }
}

/** Webhook: entrega adiada (greylisting, retry do provedor) */
export async function trackEmailDelayed(email: string, messageId?: string): Promise<void> {
  await trackFunnelEvent({
    stage: "acquisition",
    event: "email:delivery_delayed",
    email,
    data: { messageId },
  });
}

/**
 * Rotula retroativamente TODOS os eventos de um email como scanner.
 * Chamado quando um honeypot é atingido — um clique num link invisível
 * prova que o cliente de email é máquina, então opens/clicks anteriores
 * daquele endereço também eram de máquina.
 */
export async function markEmailAsScanner(email: string): Promise<number> {
  try {
    const res = await prisma.$executeRaw`
      UPDATE "FunnelEvent"
      SET data = jsonb_set(COALESCE(data, '{}'::jsonb), '{visitorKind}', '"scanner"', true)
      WHERE email = ${email}
        AND COALESCE(data->>'visitorKind', 'human') <> 'scanner'
        AND event LIKE 'email:%'
    `;
    return Number(res);
  } catch {
    return 0;
  }
}

/** Webhook: bounce */
export async function trackEmailBounced(email: string, bounceType?: string): Promise<void> {
  await trackFunnelEvent({
    stage: "churn",
    event: "email:bounced",
    email,
    data: { bounceType },
  });
}

/** Webhook: complaint (spam) */
export async function trackEmailComplaint(email: string): Promise<void> {
  await trackFunnelEvent({
    stage: "churn",
    event: "email:complaint",
    email,
  });
}

/** Página de homologação visualizada */
export async function trackHomologationView(opts: {
  cnpjFornecedor?: string;
  orgao?: string;
  uf?: string;
  source?: string;
  campaignId?: string;
}): Promise<void> {
  await trackFunnelEvent({
    stage: "acquisition",
    event: "homologation:view",
    source: opts.source ?? "direct",
    campaignId: opts.campaignId,
    data: {
      cnpjFornecedor: opts.cnpjFornecedor,
      orgao: opts.orgao,
      uf: opts.uf,
    },
  });
}

/** Signup iniciado */
export async function trackSignupStart(opts: {
  email?: string;
  source?: string;
  campaignId?: string;
  sessionId?: string;
}): Promise<void> {
  await trackFunnelEvent({
    stage: "acquisition",
    event: "signup:start",
    email: opts.email,
    source: opts.source,
    campaignId: opts.campaignId,
    sessionId: opts.sessionId,
  });
}

/** Signup completado */
export async function trackSignupComplete(opts: {
  email: string;
  organizationId: string;
  userId: string;
  source?: string;
  campaignId?: string;
  sessionId?: string;
  hasBidAuto?: boolean;
  // Identificadores do lead de origem — fecham a jornada quando o
  // usuário cadastra com e-mail diferente do prospectado
  signupToken?: string;
  cnpj?: string;
}): Promise<void> {
  await trackFunnelEvent({
    stage: "acquisition",
    event: "signup:complete",
    email: opts.email,
    organizationId: opts.organizationId,
    userId: opts.userId,
    source: opts.source,
    campaignId: opts.campaignId,
    sessionId: opts.sessionId,
    data: { hasBidAuto: opts.hasBidAuto, signupToken: opts.signupToken, cnpj: opts.cnpj },
  });
  if (opts.campaignId) {
    await prisma.campaign.update({
      where: { id: opts.campaignId },
      data: { signups: { increment: 1 } },
    }).catch(() => {});
  }
}

/** Onboarding iniciado */
export async function trackOnboardingStarted(organizationId: string, userId?: string): Promise<void> {
  await trackFunnelEvent({
    stage: "activation",
    event: "onboarding:started",
    organizationId,
    userId,
  });
}

/** Onboarding completado */
export async function trackOnboardingCompleted(organizationId: string, userId?: string): Promise<void> {
  await trackFunnelEvent({
    stage: "activation",
    event: "onboarding:completed",
    organizationId,
    userId,
  });
}

/**
 * Setup automático da conta concluído (keywords criadas, CNPJ importado,
 * radar semeado). Dispara no backend do /welcome/stream e /auto-setup —
 * NÃO é "usuário terminou o wizard" (isso é onboarding:completed, que o
 * cliente emite ao sair do /welcome pra /). Antes esses dois significados
 * estavam misturados no mesmo evento e o funil marcava "completo" pra
 * quem abandonou no passo 2.
 */
export async function trackOnboardingSetup(organizationId: string, userId?: string): Promise<void> {
  await trackFunnelEvent({
    stage: "activation",
    event: "onboarding:setup",
    organizationId,
    userId,
  });
}

/** Primeiro alerta criado */
export async function trackFirstAlert(organizationId: string, keyword?: string): Promise<void> {
  // Só registra se for o primeiro
  const existing = await prisma.funnelEvent.findFirst({
    where: { organizationId, event: "first_alert_created" },
    select: { id: true },
  });
  if (existing) return;
  await trackFunnelEvent({
    stage: "activation",
    event: "first_alert_created",
    organizationId,
    data: { keyword },
  });
}

/** Primeira oportunidade encontrada (PNCP scan encontrou matches) */
export async function trackFirstOpportunityFound(organizationId: string, count: number): Promise<void> {
  const existing = await prisma.funnelEvent.findFirst({
    where: { organizationId, event: "first_opportunity_found" },
    select: { id: true },
  });
  if (existing) return;
  await trackFunnelEvent({
    stage: "activation",
    event: "first_opportunity_found",
    organizationId,
    data: { count },
  });
}

/** Primeira notificação enviada ao usuário */
export async function trackFirstNotificationSent(organizationId: string): Promise<void> {
  const existing = await prisma.funnelEvent.findFirst({
    where: { organizationId, event: "first_notification_sent" },
    select: { id: true },
  });
  if (existing) return;
  await trackFunnelEvent({
    stage: "activation",
    event: "first_notification_sent",
    organizationId,
  });
}

/** Trial iniciado */
export async function trackTrialStarted(organizationId: string, plan?: string): Promise<void> {
  await trackFunnelEvent({
    stage: "conversion",
    event: "trial:started",
    organizationId,
    data: { plan },
  });
}

/** Checkout iniciado */
export async function trackCheckoutStarted(organizationId: string, plan?: string, amount?: number): Promise<void> {
  await trackFunnelEvent({
    stage: "conversion",
    event: "checkout:started",
    organizationId,
    data: { plan, amount },
  });
}

/** Checkout completado (pagamento aprovado) */
export async function trackCheckoutCompleted(organizationId: string, plan?: string, amount?: number, paymentId?: string): Promise<void> {
  await trackFunnelEvent({
    stage: "conversion",
    event: "checkout:completed",
    organizationId,
    data: { plan, amount, paymentId },
  });
  // Incrementa campaign conversion
  const signupEvent = await prisma.funnelEvent.findFirst({
    where: { organizationId, event: "signup:complete", campaignId: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { campaignId: true },
  });
  if (signupEvent?.campaignId) {
    await prisma.campaign.update({
      where: { id: signupEvent.campaignId },
      data: { conversions: { increment: 1 } },
    }).catch(() => {});
  }
}

/** Trial expirado sem converter */
export async function trackTrialExpired(organizationId: string): Promise<void> {
  await trackFunnelEvent({
    stage: "churn",
    event: "trial:expired",
    organizationId,
  });
}

/** Assinatura cancelada */
export async function trackSubscriptionCancelled(organizationId: string, reason?: string): Promise<void> {
  await trackFunnelEvent({
    stage: "churn",
    event: "subscription:cancelled",
    organizationId,
    data: { reason },
  });
}

/** Opt-out (descadastro de email) */
export async function trackOptOut(email: string, source?: string): Promise<void> {
  await trackFunnelEvent({
    stage: "churn",
    event: "opt_out",
    email,
    source,
  });
}

/**
 * Busca a jornada completa de um lead/usuário por email ou organizationId.
 */
export async function getUserJourney(opts: { email?: string; organizationId?: string }): Promise<any[]> {
  const where: any = {};
  if (opts.email) where.email = opts.email;
  if (opts.organizationId) where.organizationId = opts.organizationId;
  if (opts.email && opts.organizationId) {
    where.OR = [{ email: opts.email }, { organizationId: opts.organizationId }];
  }
  return prisma.funnelEvent.findMany({
    where,
    orderBy: { createdAt: "asc" },
    take: 200,
  });
}

/**
 * Agregação do funil por estágio em um período.
 */
export async function getFunnelAggregation(daysBack = 30): Promise<Record<string, number>> {
  const since = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);
  const events = await prisma.funnelEvent.groupBy({
    by: ["event"],
    where: { createdAt: { gte: since } },
    _count: { id: true },
  });
  const result: Record<string, number> = {};
  for (const e of events) {
    result[e.event] = e._count.id;
  }
  return result;
}

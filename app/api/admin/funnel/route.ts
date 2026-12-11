/**
 * GET /api/admin/funnel
 *
 * Retorna dados completos do funil de conversão:
 * - Agregação por estágio (acquisition, activation, conversion, churn)
 * - Funil sequencial (email → opened → clicked → signup → onboarding → trial → paid)
 * - Atribuição por campanha
 * - Coortes de retenção mensal
 * - Taxa de churn
 * - Jornada individual (por email ou organizationId)
 * - Tempo médio de conversão
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const { searchParams } = req.nextUrl;
  const daysBack = Math.min(365, Math.max(1, parseInt(searchParams.get("days") ?? "30")));
  const journeyEmail = searchParams.get("email");
  const journeyOrgId = searchParams.get("orgId");

  const since = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);

  // ── 1. Jornada individual (se solicitado) ─────────────────────────────────
  if (journeyEmail || journeyOrgId) {
    const where: any = {};
    if (journeyEmail && journeyOrgId) {
      where.OR = [{ email: journeyEmail }, { organizationId: journeyOrgId }];
    } else if (journeyEmail) {
      where.email = journeyEmail;
    } else {
      where.organizationId = journeyOrgId;
    }
    const events = await prisma.funnelEvent.findMany({
      where,
      orderBy: { createdAt: "asc" },
      take: 200,
    });
    return NextResponse.json({ journey: events });
  }

  // ── 2. Agregação por evento ───────────────────────────────────────────────
  // Filtra eventos de scanner de email (data->>'visitorKind' = 'scanner') e de
  // sessões internas autenticadas ('self') — só humano entra nas métricas.
  // Eventos sem rótulo (anteriores à classificação) contam como humano.
  const eventCounts = await prisma.$queryRaw<Array<{ event: string; stage: string; count: bigint }>>`
    SELECT event, stage, COUNT(*)::bigint AS count
    FROM "FunnelEvent"
    WHERE "createdAt" >= ${since}
      AND COALESCE(data->>'visitorKind', 'human') NOT IN ('scanner', 'self')
    GROUP BY event, stage
    ORDER BY count DESC
  `;

  // Volume de eventos descartados como bot/self — para transparência no painel.
  const botCounts = await prisma.$queryRaw<Array<{ visitor_kind: string; count: bigint }>>`
    SELECT data->>'visitorKind' AS visitor_kind, COUNT(*)::bigint AS count
    FROM "FunnelEvent"
    WHERE "createdAt" >= ${since}
      AND data->>'visitorKind' IN ('scanner', 'self')
    GROUP BY data->>'visitorKind'
  `;

  // ── 3. Funil sequencial ───────────────────────────────────────────────────
  const funnelSteps = [
    { event: "email:sent", label: "Emails enviados" },
    { event: "email:delivered", label: "Emails entregues" },
    { event: "email:opened", label: "Emails abertos" },
    { event: "email:clicked", label: "Cliques no link" },
    { event: "homologation:view", label: "Página de homologação" },
    { event: "homologation:signup_click", label: "Clique em signup" },
    { event: "convite:viewed", label: "Convite visualizado" },
    { event: "signup:start", label: "Signup iniciado (interagiu)" },
    { event: "signup:complete", label: "Signup completado" },
    { event: "onboarding:started", label: "Onboarding iniciado" },
    { event: "onboarding:setup", label: "Setup automático concluído" },
    { event: "onboarding:whatsapp", label: "WhatsApp informado" },
    { event: "onboarding:completed", label: "Onboarding completado" },
    { event: "first_alert_created", label: "Primeiro alerta" },
    { event: "first_opportunity_found", label: "Primeira oportunidade" },
    { event: "first_notification_sent", label: "Primeira notificação" },
    { event: "trial:started", label: "Trial iniciado" },
    { event: "trial_email:day1", label: "Email D+1 (boas-vindas)" },
    { event: "trial_email:day3", label: "Email D+3 (progresso)" },
    { event: "trial_email:day5", label: "Email D+5 (oportunidades)" },
    { event: "trial_email:day6_urgent", label: "Email D+6 (urgente)" },
    { event: "checkout:clicked", label: "Clique em pagar" },
    { event: "checkout:started", label: "Checkout iniciado" },
    { event: "checkout:error", label: "Checkout com erro" },
    { event: "payment:submitted", label: "Pagamento enviado" },
    { event: "payment:rejected", label: "Pagamento recusado" },
    { event: "checkout:completed", label: "Pagamento aprovado" },
    { event: "checkout_recovery:sent", label: "Recuperação enviada" },
    { event: "trial_email:day7_expired", label: "Email D+7 (expirado)" },
    { event: "trial:expired", label: "Trial expirado" },
    { event: "weekly_summary_sent", label: "Resumo semanal" },
    { event: "upsell_shown", label: "Upsell enviado" },
    { event: "reactivation_email_sent", label: "Win-back enviado" },
    { event: "subscription:cancelled", label: "Assinatura cancelada" },
    { event: "opt_out", label: "Descadastro" },
  ];

  const funnel = funnelSteps.map((step) => {
    const found = eventCounts.find((e) => e.event === step.event);
    return {
      event: step.event,
      label: step.label,
      count: Number(found?.count ?? 0),
    };
  });

  // Calcular taxas de conversão entre etapas
  const funnelWithRates = funnel.map((step, i) => {
    const prev = i > 0 ? funnel[i - 1] : null;
    const rate = prev && prev.count > 0 ? (step.count / prev.count) * 100 : null;
    return { ...step, conversionRate: rate };
  });

  // ── 4. Atribuição por campanha ─────────────────────────────────────────────
  const campaigns = await prisma.campaign.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  // ── 5. Atribuição por source ──────────────────────────────────────────────
  const bySource = await prisma.funnelEvent.groupBy({
    by: ["source"],
    where: { createdAt: { gte: since }, source: { not: null } },
    _count: { id: true },
    orderBy: { _count: { id: "desc" } },
    take: 20,
  });

  // ── 6. Coortes mensais (signup → conversão) ───────────────────────────────
  const signups = await prisma.funnelEvent.findMany({
    where: {
      event: "signup:complete",
      createdAt: { gte: since },
    },
    select: {
      organizationId: true,
      createdAt: true,
    },
  });

  const conversions = await prisma.funnelEvent.findMany({
    where: {
      event: "checkout:completed",
      createdAt: { gte: since },
    },
    select: {
      organizationId: true,
      createdAt: true,
    },
  });

  // Agrupar por mês
  const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const cohorts: Record<string, { month: string; signups: number; converted: number; conversionRate: number }> = {};

  for (const s of signups) {
    const key = monthKey(s.createdAt);
    if (!cohorts[key]) cohorts[key] = { month: key, signups: 0, converted: 0, conversionRate: 0 };
    cohorts[key].signups++;
  }
  for (const c of conversions) {
    // Conta como conversão do coorte do signup, não do mês do pagamento
    const signup = signups.find((s) => s.organizationId === c.organizationId);
    if (signup) {
      const key = monthKey(signup.createdAt);
      if (cohorts[key]) cohorts[key].converted++;
    }
  }
  for (const key of Object.keys(cohorts)) {
    cohorts[key].conversionRate = cohorts[key].signups > 0
      ? Math.round((cohorts[key].converted / cohorts[key].signups) * 100)
      : 0;
  }

  // ── 7. Churn (cancelamentos por mês) ──────────────────────────────────────
  const churnEvents = await prisma.funnelEvent.findMany({
    where: {
      event: { in: ["subscription:cancelled", "trial:expired"] },
      createdAt: { gte: since },
    },
    select: { event: true, createdAt: true },
  });

  const churnByMonth: Record<string, { month: string; cancelled: number; trialExpired: number }> = {};
  for (const c of churnEvents) {
    const key = monthKey(c.createdAt);
    if (!churnByMonth[key]) churnByMonth[key] = { month: key, cancelled: 0, trialExpired: 0 };
    if (c.event === "subscription:cancelled") churnByMonth[key].cancelled++;
    else churnByMonth[key].trialExpired++;
  }

  // ── 8. Tempo médio de conversão (signup → pagamento) ──────────────────────
  const orgIdsWithConversion = conversions.map((c) => c.organizationId).filter(Boolean);
  let avgTimeToConvert = null;
  if (orgIdsWithConversion.length > 0) {
    const times: number[] = [];
    for (const orgId of orgIdsWithConversion) {
      const signup = signups.find((s) => s.organizationId === orgId);
      const conv = conversions.find((c) => c.organizationId === orgId);
      if (signup && conv) {
        times.push(conv.createdAt.getTime() - signup.createdAt.getTime());
      }
    }
    if (times.length > 0) {
      avgTimeToConvert = Math.round(times.reduce((a, b) => a + b, 0) / times.length / (1000 * 60 * 60 * 24)); // dias
    }
  }

  // ── 9. Eventos recentes (timeline) ────────────────────────────────────────
  const recentEvents = await prisma.funnelEvent.findMany({
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      createdAt: true,
      stage: true,
      event: true,
      email: true,
      organizationId: true,
      source: true,
      campaignId: true,
      data: true,
    },
  });

  // ── 10. Lista de clientes com etapa atual (visão micro) ────────────────────
  // Agrupa eventos por identificador (email ou organizationId) e encontra o
  // último evento de cada cliente para determinar em qual passo do funil ele está.
  const allEventsForCustomers = await prisma.funnelEvent.findMany({
    where: { createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      createdAt: true,
      stage: true,
      event: true,
      email: true,
      organizationId: true,
      source: true,
      campaignId: true,
    },
    take: 5000,
  });

  // Indexa clientes por chave (prioriza email, depois orgId, depois sessionId)
  type CustomerEntry = {
    key: string;
    email: string | null;
    organizationId: string | null;
    latestEvent: string;
    latestStage: string;
    latestAt: Date;
    firstAt: Date;
    eventCount: number;
    source: string | null;
    events: Array<{ event: string; stage: string; createdAt: Date }>;
  };
  const customersMap = new Map<string, CustomerEntry>();

  for (const ev of allEventsForCustomers) {
    const key = ev.email || ev.organizationId || ev.id; // fallback único
    const existing = customersMap.get(key);
    if (!existing) {
      customersMap.set(key, {
        key,
        email: ev.email,
        organizationId: ev.organizationId,
        latestEvent: ev.event,
        latestStage: ev.stage,
        latestAt: ev.createdAt,
        firstAt: ev.createdAt,
        eventCount: 1,
        source: ev.source,
        events: [{ event: ev.event, stage: ev.stage, createdAt: ev.createdAt }],
      });
    } else {
      existing.eventCount++;
      existing.events.push({ event: ev.event, stage: ev.stage, createdAt: ev.createdAt });
      if (ev.createdAt > existing.latestAt) {
        existing.latestAt = ev.createdAt;
        existing.latestEvent = ev.event;
        existing.latestStage = ev.stage;
        existing.email = existing.email || ev.email;
        existing.organizationId = existing.organizationId || ev.organizationId;
        existing.source = existing.source || ev.source;
      }
      if (ev.createdAt < existing.firstAt) {
        existing.firstAt = ev.createdAt;
      }
    }
  }

  // Ordena clientes por última atividade (mais recente primeiro)
  const customers = Array.from(customersMap.values())
    .sort((a, b) => b.latestAt.getTime() - a.latestAt.getTime())
    .slice(0, 200)
    .map((c) => ({
      key: c.key,
      email: c.email,
      organizationId: c.organizationId,
      currentEvent: c.latestEvent,
      currentStage: c.latestStage,
      lastActivity: c.latestAt.toISOString(),
      firstActivity: c.firstAt.toISOString(),
      eventCount: c.eventCount,
      source: c.source,
      daysSinceLastActivity: Math.floor((Date.now() - c.latestAt.getTime()) / (1000 * 60 * 60 * 24)),
    }));

  // ── 11. Distribuição por etapa (gargalo - visão macro) ─────────────────────
  // Conta quantos clientes estão "parados" em cada etapa do funil
  const stageDistribution: Record<string, number> = {};
  for (const c of customersMap.values()) {
    stageDistribution[c.latestStage] = (stageDistribution[c.latestStage] || 0) + 1;
  }
  const stageOrder = ["acquisition", "activation", "conversion", "retention", "churn"];
  const stageDistArray = stageOrder
    .map((stage) => ({ stage, count: stageDistribution[stage] || 0 }))
    .filter((s) => s.count > 0);

  // Distribuição por evento (passo exato do funil)
  const eventDistribution: Record<string, number> = {};
  for (const c of customersMap.values()) {
    eventDistribution[c.latestEvent] = (eventDistribution[c.latestEvent] || 0) + 1;
  }
  const eventDistArray = Object.entries(eventDistribution)
    .map(([event, count]) => ({ event, count }))
    .sort((a, b) => b.count - a.count);

  return NextResponse.json({
    period: { daysBack, since },
    funnel: funnelWithRates,
    eventCounts: eventCounts.map((e) => ({ event: e.event, stage: e.stage, count: Number(e.count) })),
    // Eventos rotulados como scanner/self — excluídos das métricas acima
    botCounts: botCounts.map((b) => ({ kind: b.visitor_kind, count: Number(b.count) })),
    campaigns,
    bySource: bySource.map((s) => ({ source: s.source, count: s._count.id })),
    cohorts: Object.values(cohorts).sort((a, b) => a.month.localeCompare(b.month)),
    churnByMonth: Object.values(churnByMonth).sort((a, b) => a.month.localeCompare(b.month)),
    avgTimeToConvertDays: avgTimeToConvert,
    recentEvents,
    customers,
    stageDistribution: stageDistArray,
    eventDistribution: eventDistArray,
  });
}

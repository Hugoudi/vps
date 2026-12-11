/**
 * GET /api/admin/system-monitor
 *
 * Dashboard unificado de monitoramento do sistema:
 * 1. Status dos cron jobs (última execução inferida por dados no banco)
 * 2. Erros de acesso de usuários (logins, usuários inativos, sessões)
 * 3. Sincronização PNCP (homologações, ATAs, empenhos)
 * 4. Saúde dos portais scrapers
 * 5. Alertas de certidões e ATAs
 * 6. Status de trials
 * 7. Estatísticas do banco
 */

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";

const CRON_DEFS = [
  { key: "pncp-scan",            label: "PNCP Scan (contratações)",        schedule: "07:00 diário",    maxAgeHours: 26 },
  { key: "pncp-contratos-cache", label: "PNCP Contratos Cache",            schedule: "07:30 diário",    maxAgeHours: 26 },
  { key: "populate-contract-cache", label: "Populate Contract Cache",      schedule: "08:00 diário",    maxAgeHours: 26 },
  { key: "pncp-sync",            label: "PNCP Sync (homologações/atas/empenhos)", schedule: "08:30 diário", maxAgeHours: 26 },
  { key: "pncp-classify-backfill", label: "PNCP Classify Backfill",        schedule: "09:00 diário",    maxAgeHours: 26 },
  { key: "pncp-backfill-historico", label: "PNCP Backfill Histórico",      schedule: "09:30 diário",    maxAgeHours: 26 },
  { key: "status-backfill",      label: "Status Backfill",                 schedule: "10:00 diário",    maxAgeHours: 26 },
  { key: "portais-scan",         label: "Portais Scan (scraping)",         schedule: "11:00 diário",    maxAgeHours: 26 },
  { key: "pca-scan",             label: "PCA Scan",                        schedule: "11:30 diário",    maxAgeHours: 26 },

  { key: "certidao-alerts",      label: "Alertas de Certidões",            schedule: "08:00 diário",    maxAgeHours: 26 },
  { key: "ata-alerts",           label: "Alertas de ATAs",                 schedule: "08:30 diário",    maxAgeHours: 26 },
  { key: "slo-portais",          label: "SLO Portais",                     schedule: "09:00 diário",    maxAgeHours: 26 },
  { key: "trial-expire",         label: "Expiração de Trials",             schedule: "04:00 diário",    maxAgeHours: 26 },
  { key: "cleanup-files",        label: "Limpeza de Arquivos",             schedule: "03:00 diário",    maxAgeHours: 26 },
  { key: "cleanup-audit-logs",   label: "Limpeza de Audit Logs",           schedule: "03:00 semanal",   maxAgeHours: 7 * 26 },
  { key: "bid-monitor-poll",     label: "Bid Monitor Poll (sessões)",      schedule: "a cada 1 min",    maxAgeHours: 0.1 },
  { key: "pncp-health",          label: "PNCP Health Check",               schedule: "a cada 5 min",    maxAgeHours: 1 },
  { key: "enrich-contratos",     label: "Enriquecimento de CNPJs",         schedule: "a cada 10 min",   maxAgeHours: 1 },
];

export async function GET() {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  const now = new Date();
  const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const last7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  try {
    // ─── 1. CRON STATUS (inferido por dados no banco) ─────────────────────
    const cronStatus: any[] = [];

    // Todas as queries de cron status são independentes — rodam em paralelo
    const [
      lastPncpNotif, pncpNotifCount24h, portais,
      lastCertidaoAlert, lastAtaAlert, lastCapacityLog, lastPncpSyncBid,
      lastEnriched, lastContractDetail, lastContratoCache, lastPcaMatch,
    ] = await Promise.all([
      prisma.pncpNotification.findFirst({
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      }).catch(() => null),
      prisma.pncpNotification.count({
        where: { createdAt: { gte: last24h } },
      }).catch(() => 0),
      prisma.portalScraperConfig.findMany({
        select: { id: true, nome: true, lastScrapedAt: true, lastError: true, isActive: true },
      }).catch(() => []),

      prisma.certidaoAlert.findFirst({
        orderBy: { sentAt: "desc" },
        select: { sentAt: true },
      }).catch(() => null),
      prisma.ataAlert.findFirst({
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      }).catch(() => null),
      prisma.monitorCapacityLog.findFirst({
        orderBy: { createdAt: "desc" },
      }).catch(() => null),
      prisma.bid.findFirst({
        where: { pncpSyncedAt: { not: null } },
        orderBy: { pncpSyncedAt: "desc" },
        select: { pncpSyncedAt: true },
      }).catch(() => null),
      prisma.pncpContratoCache.findFirst({
        where: { enrichedAt: { not: null } },
        orderBy: { enrichedAt: "desc" },
        select: { enrichedAt: true },
      }).catch(() => null),
      prisma.pncpContractDetail.findFirst({
        orderBy: { updatedAt: "desc" },
        select: { updatedAt: true },
      }).catch(() => null),
      prisma.pncpContratoCache.findFirst({
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      }).catch(() => null),
      prisma.pcaMatch.findFirst({
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      }).catch(() => null),
    ]);

    const lastPortalScan = portais.length > 0
      ? portais.map(p => p.lastScrapedAt).filter(Boolean).sort((a: any, b: any) => b - a)[0]
      : null;
    const portaisComErro = portais.filter(p => p.lastError);

    // Map cron keys to last activity timestamps
    const cronLastActivity: Record<string, Date | null> = {
      "pncp-scan": lastPncpNotif?.createdAt ?? null,
      "pncp-contratos-cache": lastContratoCache?.createdAt ?? null,
      "populate-contract-cache": lastContractDetail?.updatedAt ?? null,
      "pncp-sync": lastPncpSyncBid?.pncpSyncedAt ?? null,
      "portais-scan": lastPortalScan ?? null,

      "certidao-alerts": lastCertidaoAlert?.sentAt ?? null,
      "ata-alerts": lastAtaAlert?.createdAt ?? null,
      "bid-monitor-poll": lastCapacityLog?.createdAt ?? null,
      "enrich-contratos": lastEnriched?.enrichedAt ?? null,
      "pca-scan": lastPcaMatch?.createdAt ?? null,
    };

    for (const def of CRON_DEFS) {
      const lastActivity = cronLastActivity[def.key];
      const ageHours = lastActivity ? (Date.now() - lastActivity.getTime()) / (1000 * 60 * 60) : null;
      const isStale = ageHours !== null && ageHours > def.maxAgeHours;
      const neverRan = ageHours === null;

      cronStatus.push({
        ...def,
        lastActivity: lastActivity?.toISOString() ?? null,
        ageHours: ageHours !== null ? Math.round(ageHours * 10) / 10 : null,
        status: neverRan ? "unknown" : isStale ? "stale" : "ok",
      });
    }

    // ─── 2-7. Todas as queries independentes rodam em paralelo ───────────
    const threeDaysFromNow = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);

    const [
      recentLogins, loginCount24h, inactiveUsers, activeSessions, expiredSessions,
      usersNeverLoggedIn, totalUsers, homologados, atasPublicadas, totalAtas,
      totalCommitments, recentHomologacoes, recentAtas, recentEmpenhos, orgsSemCnpj,
      portalAlertas24h, certidoesVencendo, certidoesVencidas, certidaoAlerts7d,
      atasVencendo, atasVencidas, atasStatusVencida, trialActive, trialExpiringSoon,
      trialExpired, totalOrgs, activeOrgs, suspendedOrgs, cancelledOrgs, totalBids,
      totalProposals, webhookErrors24h, webhookTotal24h, activeBidMonitors, offlineBidMonitors,
    ] = await Promise.all([
      // 2. USER ACCESS
      prisma.auditLog.findMany({
        where: { action: "USER_LOGIN", createdAt: { gte: last24h } },
        select: { userId: true, createdAt: true, description: true },
        orderBy: { createdAt: "desc" },
        take: 20,
      }).catch(() => []),
      prisma.auditLog.count({
        where: { action: "USER_LOGIN", createdAt: { gte: last24h } },
      }).catch(() => 0),
      prisma.user.count({ where: { isActive: false } }).catch(() => 0),
      prisma.session.count({ where: { expiresAt: { gt: now } } }).catch(() => 0),
      prisma.session.count({ where: { expiresAt: { lt: now } } }).catch(() => 0),
      prisma.user.count({ where: { lastSeenAt: null, isActive: true } }).catch(() => 0),
      prisma.user.count().catch(() => 0),
      // 3. PNCP SYNC
      prisma.bid.count({ where: { bidStatus: "HOMOLOGADO" } }).catch(() => 0),
      prisma.bid.count({ where: { bidStatus: "ATA_PUBLICADA" } }).catch(() => 0),
      prisma.ata.count().catch(() => 0),
      prisma.commitment.count().catch(() => 0),
      prisma.bid.count({ where: { bidStatus: "HOMOLOGADO", pncpSyncedAt: { gte: last7d } } }).catch(() => 0),
      prisma.ata.count({ where: { pncpSyncedAt: { gte: last7d } } }).catch(() => 0),
      prisma.commitment.count({ where: { createdAt: { gte: last7d } } }).catch(() => 0),
      prisma.organization.count({
        where: { status: { in: ["ACTIVE", "TRIAL"] }, company: { some: { cnpj: null, isActive: true } } },
      }).catch(() => 0),
      // 4. PORTAL SCRAPER HEALTH
      prisma.portalAlerta.count({ where: { createdAt: { gte: last24h } } }).catch(() => 0),
      // 5. CERTIDÃO & ATA ALERTS
      prisma.certidao.count({ where: { status: "VENCENDO" } }).catch(() => 0),
      prisma.certidao.count({ where: { status: "VENCIDA" } }).catch(() => 0),
      prisma.certidaoAlert.count({ where: { sentAt: { gte: last7d } } }).catch(() => 0),
      prisma.ataAlert.count({ where: { type: "VENCIMENTO", createdAt: { gte: last7d } } }).catch(() => 0),
      prisma.ataAlert.count({ where: { type: "VENCIDA", createdAt: { gte: last7d } } }).catch(() => 0),
      prisma.ata.count({ where: { status: "VENCIDA" } }).catch(() => 0),
      // 6. TRIAL STATUS
      prisma.organization.count({ where: { status: "TRIAL", trialEndsAt: { gt: now } } }).catch(() => 0),
      prisma.organization.count({ where: { status: "TRIAL", trialEndsAt: { gt: now, lt: threeDaysFromNow } } }).catch(() => 0),
      prisma.organization.count({ where: { status: "TRIAL", trialEndsAt: { lt: now } } }).catch(() => 0),
      // 7. DATABASE STATS
      prisma.organization.count().catch(() => 0),
      prisma.organization.count({ where: { status: "ACTIVE" } }).catch(() => 0),
      prisma.organization.count({ where: { status: "SUSPENDED" } }).catch(() => 0),
      prisma.organization.count({ where: { status: "CANCELLED" } }).catch(() => 0),
      prisma.bid.count().catch(() => 0),
      prisma.proposal.count().catch(() => 0),
      // Webhook logs
      prisma.mercadoPagoWebhookLog.count({ where: { status: "error", receivedAt: { gte: last24h } } }).catch(() => 0),
      prisma.mercadoPagoWebhookLog.count({ where: { receivedAt: { gte: last24h } } }).catch(() => 0),
      // Bid monitors
      prisma.bidMonitor.count({ where: { isActive: true } }).catch(() => 0),
      prisma.bidMonitor.count({ where: { isActive: true, lastStatus: "OFFLINE" } }).catch(() => 0),
    ]);

    // ─── 4. PORTAL SCRAPER HEALTH (derived from portais) ──────────────────
    const portaisAtivos = portais.filter(p => p.isActive).length;
    const portaisComErroCount = portaisComErro.length;

    // ─── 8. ENVIRONMENT HEALTH ────────────────────────────────────────────
    const env = {
      hasDatabase: !!process.env.DATABASE_URL,
      hasRedis: !!process.env.UPSTASH_REDIS_REST_URL,
      hasCronSecret: !!process.env.CRON_SECRET,
      hasMpToken: !!process.env.MP_ACCESS_TOKEN,
      hasMpWebhookSecret: !!process.env.MP_WEBHOOK_SECRET,
      hasResend: !!process.env.RESEND_API_KEY,
      hasOpenAI: !!process.env.OPENAI_API_KEY,
      nodeEnv: process.env.NODE_ENV ?? "unknown",
      appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "",
    };

    // ─── Overall system health ────────────────────────────────────────────
    const staleCrons = cronStatus.filter(c => c.status === "stale").length;
    const unknownCrons = cronStatus.filter(c => c.status === "unknown").length;
    let overall = "healthy";
    if (staleCrons >= 3 || portaisComErroCount > 0 || webhookErrors24h > 5 || trialExpired > 0) {
      overall = "degraded";
    }
    if (staleCrons >= 5 || !env.hasDatabase || !env.hasCronSecret) {
      overall = "critical";
    }

    return NextResponse.json({
      overall,
      timestamp: now.toISOString(),
      crons: cronStatus,
      userAccess: {
        recentLogins,
        loginCount24h,
        inactiveUsers,
        activeSessions,
        expiredSessions,
        usersNeverLoggedIn,
        totalUsers,
      },
      pncpSync: {
        homologados,
        atasPublicadas,
        totalAtas,
        totalCommitments,
        recentHomologacoes,
        recentAtas,
        recentEmpenhos,
        orgsSemCnpj,
        lastSync: lastPncpSyncBid?.pncpSyncedAt?.toISOString() ?? null,
      },
      portais: {
        ativos: portaisAtivos,
        comErro: portaisComErroCount,
        total: portais.length,
        alertas24h: portalAlertas24h,
        details: portais.map(p => ({
          nome: p.nome,
          lastScrapedAt: p.lastScrapedAt?.toISOString() ?? null,
          lastError: p.lastError,
          isActive: p.isActive,
        })),
      },
      alerts: {
        certidoesVencendo,
        certidoesVencidas,
        certidaoAlerts7d,
        atasVencendo,
        atasVencidas,
        atasStatusVencida,
      },
      trials: {
        active: trialActive,
        expiringSoon: trialExpiringSoon,
        expired: trialExpired,
      },
      database: {
        totalOrgs,
        activeOrgs,
        suspendedOrgs,
        cancelledOrgs,
        totalBids,
        totalProposals,
        totalUsers,
        activeBidMonitors,
        offlineBidMonitors,
      },
      webhooks: {
        total24h: webhookTotal24h,
        errors24h: webhookErrors24h,
      },
      capacity: lastCapacityLog ? {
        totalMonitors: lastCapacityLog.totalMonitors,
        uniqueUrls: lastCapacityLog.uniqueUrls,
        newEvents: lastCapacityLog.newEvents,
        errorCount: lastCapacityLog.errorCount,
        capacityPct: lastCapacityLog.capacityPct,
        avgResponseMs: lastCapacityLog.avgResponseMs,
        lastRun: lastCapacityLog.createdAt.toISOString(),
      } : null,
      env,
      staleCrons,
      unknownCrons,
    });
  } catch (error: any) {
    logger.error({ err: error }, "[system-monitor] error");
    return NextResponse.json({ error: "Erro ao coletar métricas", details: error.message }, { status: 500 });
  }
}

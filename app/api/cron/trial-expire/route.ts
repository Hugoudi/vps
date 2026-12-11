/**
 * GET /api/cron/trial-expire
 *
 * Converte organizações com TRIAL expirado (trialEndsAt < now) para SUSPENDED.
 * Deve rodar diariamente via cron job.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { checkCronAuth } from "@/lib/cron-auth";
import { trackTrialExpired, trackFunnelEvent } from "@/lib/funnel-db";
import { sendPeriodExpiringEmail } from "@/lib/email";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  const now = new Date();

  try {
    // ── Aviso ANTES de suspender (D-3 e D-1) ──────────────────────────────
    // Pix/boleto não renovam sozinhos. Sem este aviso o cliente que pagou
    // descobre o vencimento quando já está bloqueado — e o winback pós-trial
    // não o alcança, porque exige trialEndsAt (pagante tem null).
    let avisados = 0;
    const aVencer = await prisma.organization.findMany({
      where: {
        status: "ACTIVE",
        mpSubscriptionId: null,
        currentPeriodEnd: { gte: now, lte: new Date(now.getTime() + 3 * 86400000) },
      },
      select: {
        id: true, plan: true, currentPeriodEnd: true,
        user: { select: { email: true, name: true }, take: 1 },
      },
    });
    for (const org of aVencer) {
      const u = org.user[0];
      if (!u?.email || !org.currentPeriodEnd) continue;
      const daysLeft = Math.ceil((org.currentPeriodEnd.getTime() - now.getTime()) / 86400000);
      if (daysLeft !== 3 && daysLeft !== 1) continue;
      const stageEvent = `period_expiring:d${daysLeft}`;
      const jaEnviado = await prisma.funnelEvent.findFirst({
        where: {
          organizationId: org.id,
          event: stageEvent,
          createdAt: { gte: new Date(now.getTime() - 20 * 3600000) },
        },
        select: { id: true },
      }).catch(() => null);
      if (jaEnviado) continue;
      try {
        const opportunitiesCount = await prisma.pncpNotification.count({
          where: {
            organizationId: org.id,
            OR: [{ dataEncerramentoProposta: { gte: now } }, { dataEncerramentoProposta: null }],
          },
        }).catch(() => 0);
        await sendPeriodExpiringEmail({
          to: u.email,
          name: u.name ?? "Cliente",
          planLabel: String(org.plan ?? "seu plano"),
          daysLeft,
          opportunitiesCount,
        });
        avisados++;
        trackFunnelEvent({ stage: "retention", event: stageEvent, organizationId: org.id, data: { daysLeft } }).catch(() => {});
      } catch (e: any) {
        logger.error({ orgId: org.id, error: e?.message }, "[cron/trial-expire] aviso de vencimento falhou");
      }
    }

    const expired = await prisma.organization.findMany({
      where: {
        status: "TRIAL",
        trialEndsAt: { lt: now },
      },
      select: { id: true, name: true },
    });

    // Período de pagamento avulso vencido (Pix/boleto/cartão único): a org
    // pagou um mês/ano e nunca renovou. Assinaturas autorizadas (mpSubscriptionId)
    // são gerenciadas pelos webhooks do MP — mas um mpSubscriptionId órfão
    // (subscribe abandonado, sub "pending" no MP) não deve proteger ninguém:
    // confere o status remoto antes de isentar.
    const expiredCandidates = await prisma.organization.findMany({
      where: {
        status: "ACTIVE",
        currentPeriodEnd: { lt: now },
      },
      select: { id: true, name: true, mpSubscriptionId: true },
    });

    const periodExpired = [];
    for (const o of expiredCandidates) {
      if (!o.mpSubscriptionId) {
        periodExpired.push(o);
        continue;
      }
      const subOk = await fetch(
        `https://api.mercadopago.com/preapproval/${o.mpSubscriptionId}`,
        { headers: { Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN ?? ""}` } }
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((s: any) => s?.status === "authorized")
        .catch(() => true); // MP fora do ar → não suspende por precaução
      if (!subOk) periodExpired.push(o);
    }

    if (periodExpired.length > 0) {
      await prisma.organization.updateMany({
        where: { id: { in: periodExpired.map((o) => o.id) } },
        data: { status: "SUSPENDED" },
      });
      await prisma.auditLog.createMany({
        data: periodExpired.map((o) => ({
          action: "OTHER" as const,
          entityType: "Organization",
          entityId: o.id,
          organizationId: o.id,
          description: `Período pago expirado sem renovação — organização suspensa automaticamente`,
        })),
      });
      logger.warn({ count: periodExpired.length, ids: periodExpired.map((o) => o.id) },
        "[cron/trial-expire] Orgs ACTIVE suspensas — período avulso vencido sem renovação");
    }

    if (expired.length === 0) {
      return NextResponse.json({ ok: true, expired: 0, periodExpired: periodExpired.length, avisados });
    }

    const ids = expired.map((o) => o.id);

    await prisma.organization.updateMany({
      where: { id: { in: ids } },
      data: { status: "SUSPENDED" },
    });

    await prisma.auditLog.createMany({
      data: expired.map((o) => ({
        action: "OTHER",
        entityType: "Organization",
        entityId: o.id,
        organizationId: o.id,
        description: `Trial expirado — organização suspensa automaticamente`,
      })),
    });

    logger.info({ count: expired.length }, "[cron/trial-expire] Trials expired and suspended");

    // Tracking de funil: trial expirado para cada org
    for (const o of expired) {
      trackTrialExpired(o.id).catch(() => {});
    }

    return NextResponse.json({ ok: true, expired: expired.length, periodExpired: periodExpired.length, avisados });
  } catch (err: any) {
    logger.error({ error: err.message }, "[cron/trial-expire] Error");
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) { return GET(req); }

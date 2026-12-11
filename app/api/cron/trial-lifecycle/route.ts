/**
 * POST /api/cron/trial-lifecycle
 *
 * Cron diário (08h00 BRT) que envia emails de lifecycle do trial:
 *   - D+1: boas-vindas + primeira oportunidade
 *   - D+3: progresso do trial
 *   - D+6: alerta de expiração em 24h
 *   - D+7: trial expirado
 *
 * Também envia:
 *   - Email semanal de resumo (segundas-feiras)
 *   - Win-back 7 e 30 dias após churn
 *
 * Autorizado por Bearer CRON_SECRET.
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { checkCronAuth } from "@/lib/cron-auth";
import {
  sendTrialLifecycleEmail,
  sendWeeklySummaryEmail,
  sendWinBackEmail,
  sendTrialWinBackEmail,
  sendSecondChanceEmail,
  type TrialOpportunity,
  type TrialCompetitorContract,
} from "@/lib/email";
import { fetchPncpOpenProposals } from "@/lib/pncp";
import { isMarketingEmailEnabled } from "@/lib/email-marketing";
import { loadSuppressedEmails } from "@/lib/email-suppression";
import { logger } from "@/lib/logger";
import { trackFunnelEvent, trackTrialExpired } from "@/lib/funnel-db";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  // EMAIL_MARKETING_ENABLED gateia só os winbacks (marketing puro). Os
  // emails de lifecycle do trial (D1-D7) e o resumo semanal rodam sempre —
  // a early-return anterior silenciava a cadência inteira se a flag sumisse.
  const marketingOn = isMarketingEmailEnabled();

  const stats = { trialDay1: 0, trialDay3: 0, trialDay5: 0, trialDay6: 0, trialExpired: 0, weekly: 0, winback: 0, secondChance: 0, skippedInactive: 0, skippedOptOut: 0, errors: [] as string[] };
  const now = new Date();

  // Supressão global: quem descadastrou (opt-out, bounce, complaint) não
  // recebe lifecycle nenhum — D1-D7, semanal, winback, segunda chance.
  // Sem isso o opt-out só segurava a prospecção fria e o trial-lifecycle
  // continuava mandando (compliance LGPD + risco de spam complaint).
  const suppressed = await loadSuppressedEmails();

  try {
    // ── Trial lifecycle ──────────────────────────────────────────────────────
    const trialOrgs = await prisma.organization.findMany({
      where: {
        // SUSPENDED incluído: trial-expire flipa o status às 23h30 — sem isso
        // o email "seu trial expirou" nunca alcançaria quem venceu ontem.
        status: { in: ["TRIAL", "SUSPENDED"] },
        trialEndsAt: { not: null, gte: new Date(now.getTime() - 2 * 86400000) },
      },
      select: {
        id: true,
        trialEndsAt: true,
        onboardingOrgao: true,
        user: { select: { email: true, name: true, createdAt: true, lastSeenAt: true }, take: 1 },
      },
    });

    for (const org of trialOrgs) {
      if (!org.trialEndsAt) continue;
      const daysSinceSignup = Math.floor((now.getTime() - org.trialEndsAt.getTime() + 7 * 86400000) / 86400000);
      const daysLeft = Math.ceil((org.trialEndsAt.getTime() - now.getTime()) / 86400000);
      const user = org.user[0];
      if (!user) continue;
      if (suppressed.has(user.email.toLowerCase())) { stats.skippedOptOut++; continue; }

      // Gate de engajamento: D3/D5 (educativos de meio de ciclo) só disparam
      // para quem completou o /welcome (auto-setup grava PncpKeyword) E voltou
      // a usar o sistema depois do cadastro (lastSeenAt >12h — a sessão do
      // signup não conta). D1 é boas-vindas/contexto — vai para TODOS: quem
      // cadastrou e sumiu é exatamente quem precisa ser lembrado de que o
      // radar já está trabalhando. D6/D7 (urgência) também passam sempre.
      const isGatedStage = daysSinceSignup === 3 || daysSinceSignup === 5;
      if (isGatedStage) {
        const keywordCount = await prisma.pncpKeyword.count({
          where: { organizationId: org.id },
        });
        const usedAfterSignup =
          user.lastSeenAt != null &&
          user.lastSeenAt.getTime() - user.createdAt.getTime() > 12 * 3600 * 1000;
        if (keywordCount === 0 || !usedAfterSignup) {
          stats.skippedInactive++;
          continue;
        }
      }

      try {
        // Dedup: o cron roda de hora em hora mas a janela de cada estágio
        // dura ~24h — sem checagem, cada execução reenviava o mesmo email
        // (medsaude recebeu day6_urgent 2x em 45min em 15/10). O evento do
        // funil gravado pós-envio serve de marca; janela de 20h cobre a
        // sobreposição sem suprimir o estágio seguinte.
        const stageEvent =
          daysSinceSignup === 1 ? "trial_email:day1" :
          daysSinceSignup === 3 ? "trial_email:day3" :
          daysSinceSignup === 5 ? "trial_email:day5" :
          daysLeft === 1 ? "trial_email:day6_urgent" :
          (daysLeft <= 0 && daysLeft >= -1) ? "trial_email:day7_expired" : null;
        if (!stageEvent) continue;
        // day7_expired cobre daysLeft 0 e -1 (dois dias): com 20h ele saía 2×
        // por org (12 orgs receberam duplicado entre 16 e 18/10).
        const dedupHours = stageEvent === "trial_email:day7_expired" ? 72 : 20;
        const emailJaEnviado = await prisma.funnelEvent.findFirst({
          where: {
            organizationId: org.id,
            event: stageEvent,
            createdAt: { gte: new Date(now.getTime() - dedupHours * 3600000) },
          },
          select: { id: true },
        }).catch(() => null);
        if (emailJaEnviado) continue;

        // Conta oportunidades ainda abertas (prazo no futuro ou sem prazo)
        const opportunitiesCount = await prisma.pncpNotification.count({
          where: {
            organizationId: org.id,
            OR: [
              { dataEncerramentoProposta: { gte: now } },
              { dataEncerramentoProposta: null },
            ],
          },
        });

        // Busca oportunidades abertas pra mostrar no email — as que fecham
        // MAIS CEDO primeiro (urgência real). Antes ordenava por data asc sem
        // filtro: os 10 primeiros eram sempre editais já encerrados, e o email
        // de urgência exibia uma tabela inteira de "encerrado".
        const oppRecords = await prisma.pncpNotification.findMany({
          where: {
            organizationId: org.id,
            OR: [
              { dataEncerramentoProposta: { gte: now } },
              { dataEncerramentoProposta: null },
            ],
          },
          orderBy: { dataEncerramentoProposta: "asc" },
          take: 10,
          select: {
            orgaoNome: true,
            objeto: true,
            valorEstimado: true,
            uf: true,
            dataEncerramentoProposta: true,
            pncpUrl: true,
          },
        });

        const opportunities: TrialOpportunity[] = oppRecords.map((o) => ({
          orgaoNome: o.orgaoNome,
          objeto: o.objeto,
          valorEstimado: o.valorEstimado,
          uf: o.uf,
          dataEncerramentoProposta: o.dataEncerramentoProposta,
          pncpUrl: o.pncpUrl,
        }));

        const totalOpportunitiesValue = oppRecords.reduce((sum, o) => sum + (o.valorEstimado ?? 0), 0);

        // Busca contratos de concorrentes no cache PNCP (mesma UF, últimos 7 dias)
        // Apenas para D+5 e D+6
        let competitorContracts: TrialCompetitorContract[] = [];
        if (daysSinceSignup === 5 || daysLeft === 1) {
          // Pega UF da primeira keyword ativa da org
          const kw = await prisma.pncpKeyword.findFirst({
            where: { organizationId: org.id, isActive: true, uf: { not: null } },
            select: { uf: true },
          });
          const uf = kw?.uf ?? null;
          const weekAgo = new Date(now.getTime() - 7 * 86400000);

          if (uf) {
            const contracts = await prisma.pncpContratoCache.findMany({
              where: {
                ufOrgao: uf,
                dataPublicacao: { gte: weekAgo },
                valorGlobal: { gt: 0 },
                nomeFornecedor: { not: null },
              },
              orderBy: { dataPublicacao: "desc" },
              take: 10,
              select: {
                nomeFornecedor: true,
                nomeOrgao: true,
                objeto: true,
                valorGlobal: true,
                ufOrgao: true,
                dataPublicacao: true,
                urlContrato: true,
              },
            });
            competitorContracts = contracts.map((c) => ({
              nomeFornecedor: c.nomeFornecedor ?? "Empresa",
              nomeOrgao: c.nomeOrgao ?? "Orgao publico",
              objeto: c.objeto ?? "",
              valorGlobal: c.valorGlobal,
              ufOrgao: c.ufOrgao,
              dataPublicacao: c.dataPublicacao,
              urlContrato: c.urlContrato,
            }));
          }
        }

        if (daysSinceSignup === 1) {
          await sendTrialLifecycleEmail({
            to: user.email,
            name: user.name ?? "Usuario",
            stage: "day1",
            orgao: org.onboardingOrgao,
            opportunitiesCount,
            opportunities,
            totalOpportunitiesValue,
            trialEndsAt: org.trialEndsAt,
          });
          stats.trialDay1++;
          trackFunnelEvent({ stage: "retention", event: "trial_email:day1", organizationId: org.id, data: { opportunitiesCount } }).catch(() => {});
        } else if (daysSinceSignup === 3) {
          await sendTrialLifecycleEmail({
            to: user.email,
            name: user.name ?? "Usuario",
            stage: "day3",
            orgao: org.onboardingOrgao,
            opportunitiesCount,
            opportunities,
            totalOpportunitiesValue,
            trialEndsAt: org.trialEndsAt,
          });
          stats.trialDay3++;
          trackFunnelEvent({ stage: "retention", event: "trial_email:day3", organizationId: org.id, data: { opportunitiesCount } }).catch(() => {});
        } else if (daysSinceSignup === 5) {
          await sendTrialLifecycleEmail({
            to: user.email,
            name: user.name ?? "Usuario",
            stage: "day5",
            orgao: org.onboardingOrgao,
            opportunitiesCount,
            opportunities,
            competitorContracts,
            totalOpportunitiesValue,
            trialEndsAt: org.trialEndsAt,
          });
          stats.trialDay5++;
          trackFunnelEvent({ stage: "retention", event: "trial_email:day5", organizationId: org.id, data: { opportunitiesCount } }).catch(() => {});
        } else if (daysLeft === 1) {
          await sendTrialLifecycleEmail({
            to: user.email,
            name: user.name ?? "Usuario",
            stage: "day6",
            orgao: org.onboardingOrgao,
            opportunitiesCount,
            opportunities,
            competitorContracts,
            totalOpportunitiesValue,
            trialEndsAt: org.trialEndsAt,
          });
          stats.trialDay6++;
          trackFunnelEvent({ stage: "retention", event: "trial_email:day6_urgent", organizationId: org.id, data: { daysLeft: 1 } }).catch(() => {});
        } else if (daysLeft <= 0 && daysLeft >= -1) {
          // Trial expirou hoje ou ontem
          await sendTrialLifecycleEmail({
            to: user.email,
            name: user.name ?? "Usuario",
            stage: "day7_expired",
            orgao: org.onboardingOrgao,
            opportunitiesCount,
            opportunities,
            totalOpportunitiesValue,
            trialEndsAt: org.trialEndsAt,
          });
          stats.trialExpired++;
          trackTrialExpired(org.id).catch(() => {});
          trackFunnelEvent({ stage: "churn", event: "trial_email:day7_expired", organizationId: org.id }).catch(() => {});

          // Nao muda status (TRIAL_EXPIRED nao existe no enum) — apenas envia email
        }
      } catch (err) {
        stats.errors.push(`trial ${org.id}: ${(err as Error).message?.slice(0, 100)}`);
      }
    }

    // ── Email semanal de resumo (segundas-feiras) ────────────────────────────
    const isMonday = now.getDay() === 1;
    if (isMonday) {
      const activeOrgs = await prisma.organization.findMany({
        where: {
          status: { in: ["TRIAL", "ACTIVE"] },
          plan: { not: "FREE" },
        },
        select: {
          id: true,
          onboardingOrgao: true,
          user: { select: { email: true, name: true }, take: 1 },
          _count: {
            select: {
              pncpNotification: true,
              contractAlert: true,
              certidao: true,
            },
          },
        },
      });

      for (const org of activeOrgs) {
        const user = org.user[0];
        if (!user) continue;
        if (suppressed.has(user.email.toLowerCase())) { stats.skippedOptOut++; continue; }

        try {
          // Oportunidades nos últimos 7 dias
          const weekAgo = new Date(now.getTime() - 7 * 86400000);
          const newOpportunities = await prisma.pncpNotification.count({
            where: {
              organizationId: org.id,
              createdAt: { gte: weekAgo },
            },
          });

          // ATAs vencendo nos próximos 30 dias (via proposal → bid → organization)
          const atasExpiring = await prisma.ata.count({
            where: {
              proposal: { bid: { organizationId: org.id } },
              dataFim: {
                gte: now,
                lte: new Date(now.getTime() + 30 * 86400000),
              },
            },
          }).catch(() => 0);

          // Contratos vencendo nos próximos 30 dias
          const contractsExpiring = await prisma.contrato.count({
            where: {
              organizationId: org.id,
              dataFim: {
                gte: now,
                lte: new Date(now.getTime() + 30 * 86400000),
              },
            },
          }).catch(() => 0);

          // Órgãos monitorados (keywords distintas)
          const orgaosMonitored = await prisma.pncpKeyword.count({
            where: { organizationId: org.id, isActive: true },
          }).catch(() => 0);

          // Concorrentes ativos
          const competitorsActive = await prisma.licitanteProspecto.count({
            where: { organizationId: org.id, status: { not: "DESCARTADO" } },
          }).catch(() => 0);

          await sendWeeklySummaryEmail({
            to: user.email,
            name: user.name ?? "Usuário",
            orgaosMonitored,
            newOpportunities,
            atasExpiring,
            contractsExpiring,
            competitorsActive,
          });
          stats.weekly++;
          trackFunnelEvent({ stage: "retention", event: "weekly_summary_sent", organizationId: org.id, data: { newOpportunities, atasExpiring, contractsExpiring } }).catch(() => {});
        } catch (err) {
          stats.errors.push(`weekly ${org.id}: ${(err as Error).message?.slice(0, 100)}`);
        }
      }
    }

    // ── Win-back (7 e 30 dias após churn) ─────────────────────────────────────
    const churnedOrgs = !marketingOn ? [] : await prisma.organization.findMany({
      where: {
        status: "CANCELLED",
        updatedAt: {
          gte: new Date(now.getTime() - 31 * 86400000),
          lte: new Date(now.getTime() - 6 * 86400000),
        },
      },
      select: {
        id: true,
        updatedAt: true,
        onboardingOrgao: true,
        user: { select: { email: true, name: true }, take: 1 },
      },
    });

    for (const org of churnedOrgs) {
      const user = org.user[0];
      if (!user) continue;
      if (suppressed.has(user.email.toLowerCase())) { stats.skippedOptOut++; continue; }
      const daysSinceChurn = Math.floor((now.getTime() - org.updatedAt.getTime()) / 86400000);

      if (daysSinceChurn === 7 || daysSinceChurn === 30) {
        try {
          // Verifica se já enviou win-back (AuditLog)
          const alreadySent = await prisma.auditLog.findFirst({
            where: {
              organizationId: org.id,
              action: "OTHER",
              entityType: "Organization",
              description: { contains: "winback_email_sent" },
            },
          }).catch(() => null);

          if (alreadySent) continue;

          await sendWinBackEmail({
            to: user.email,
            name: user.name ?? "Usuário",
            orgao: org.onboardingOrgao,
            daysSinceChurn,
          });

          await prisma.auditLog.create({
            data: {
              organizationId: org.id,
              userId: null,
              action: "OTHER",
              entityType: "Organization",
              entityId: org.id,
              description: "winback_email_sent",
              newValues: { days: daysSinceChurn } as any,
            },
          }).catch(() => {});

          stats.winback++;
          trackFunnelEvent({ stage: "retention", event: "reactivation_email_sent", organizationId: org.id, data: { daysSinceChurn } }).catch(() => {});
        } catch (err) {
          stats.errors.push(`winback ${org.id}: ${(err as Error).message?.slice(0, 100)}`);
        }
      }
    }

    // ── Segunda chance de trial — REMOVIDA (política "torneira fechada") ────
    // Re-ativava trial +7 dias sem a pessoa fazer nada: a torneira de
    // produto grátis reabria sozinha e o paywall nunca mordia. Decisão
    // 27/10: trial expirou → o único email é o day7_expired (aviso +
    // CTA pro checkout). Reativação agora é manual (WhatsApp) ou paga.

    // ── Win-back pós-trial — REMOVIDO (mesma política) ───────────────────────
    // D+3/D+7 pós-expiração mandavam "volta, seus editais continuam
    // chegando" — era o produto grátis insistindo em existir depois da
    // morte do trial. O suspenso que clicar em qualquer link antigo cai
    // no /config/plan via middleware.

    // ── Abandono de checkout ──────────────────────────────────────────────
    // Consolidado no cron dedicado /api/cron/checkout-recovery (T1 +4h,
    // T2 +26h). O bloco embutido que existia aqui mandava um 3º email com
    // dedup em namespace diferente — um abandono gerava até 3 mensagens.

    logger.info("[trial-lifecycle] concluído");
    return NextResponse.json({ ok: true, stats });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error("[trial-lifecycle] erro fatal");
    return NextResponse.json({ ok: false, error: msg.slice(0, 500) }, { status: 500 });
  }
}

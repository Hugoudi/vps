/**
 * POST /api/cron/checkout-recovery
 *
 * Cron de hora em hora que recupera checkouts abandonados:
 *   - checkout:started com organizationId, sem checkout:completed depois
 *   - Tentativa 1: +4h  — assinatura pendente + link direto
 *   - Tentativa 2: +26h — o que para sem a assinatura + editais novos
 *
 * Dedup via AuditLog (checkout_recovery_sent:{n}).
 * Suprime orgs ACTIVE ou com checkout:completed posterior.
 *
 * Autorizado por Bearer CRON_SECRET.
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { checkCronAuth } from "@/lib/cron-auth";
import { isLifecycleEmailEnabled } from "@/lib/email-marketing";
import { sendCheckoutRecoveryEmail } from "@/lib/email";
import { fetchPncpOpenProposals } from "@/lib/pncp";
import { loadSuppressedEmails } from "@/lib/email-suppression";
import { logger } from "@/lib/logger";
import { trackFunnelEvent } from "@/lib/funnel-db";

export const runtime = "nodejs";
export const maxDuration = 120;

const JANELA_MAX_H = 72; // ignora abandono com mais de 3 dias
const T1_H = 4;
const T2_H = 26;

export async function POST(req: NextRequest) { return GET(req); }
export async function GET(req: NextRequest) {
  const authError = checkCronAuth(req);
  if (authError) return authError;

  // Ciclo de vida, não marketing: estava atrás de EMAIL_MARKETING_ENABLED,
  // que é false por padrão — então a recuperação do checkout (maior intenção
  // de compra do funil) ficava morta junto com a prospecção fria.
  if (!isLifecycleEmailEnabled()) {
    return NextResponse.json({ ok: true, disabled: true, msg: "E-mail de ciclo de vida desabilitado (EMAIL_LIFECYCLE_ENABLED=false)" });
  }

  const stats = { elegiveis: 0, enviados1: 0, enviados2: 0, suprimidos: 0, skippedOptOut: 0, errors: [] as string[] };
  const now = new Date();

  // Supressão global: opt-out/bounce/complaint não recebe recovery — quem
  // descadastrou abandonando checkout não pode virar spam complaint.
  const suppressed = await loadSuppressedEmails();

  try {
    const inicioJanela = new Date(now.getTime() - JANELA_MAX_H * 3600_000);
    const fimJanela = new Date(now.getTime() - T1_H * 3600_000);

    // checkouts iniciados/clicados na janela, com org identificada
    // (clicked captura também tentativas que falharam antes do MP responder)
    const starts = await prisma.funnelEvent.findMany({
      where: {
        event: { in: ["checkout:started", "checkout:clicked"] },
        organizationId: { not: null },
        createdAt: { gte: inicioJanela, lte: fimJanela },
      },
      select: { organizationId: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    });

    // um registro por org — o mais recente
    const porOrg = new Map<string, Date>();
    for (const s of starts) {
      if (s.organizationId && !porOrg.has(s.organizationId)) {
        porOrg.set(s.organizationId, s.createdAt);
      }
    }

    for (const [orgId, startedAt] of porOrg) {
      try {
        // completou depois? → não é abandono
        const completed = await prisma.funnelEvent.findFirst({
          where: {
            organizationId: orgId,
            // payment:* cobre o Brick: PIX pendente não dispara
            // checkout:completed mas não deve receber recovery.
            event: { in: ["checkout:completed", "payment:approved", "payment:pending"] },
            createdAt: { gte: startedAt },
          },
          select: { id: true },
        });
        if (completed) { stats.suprimidos++; continue; }

        const org = await prisma.organization.findUnique({
          where: { id: orgId },
          select: {
            id: true,
            status: true,
            user: { select: { email: true, name: true }, take: 1 },
          },
        });
        const user = org?.user[0];
        if (!org || !user) continue;
        if (org.status === "ACTIVE") { stats.suprimidos++; continue; }
        if (suppressed.has(user.email.toLowerCase())) { stats.skippedOptOut++; continue; }

        const horas = (now.getTime() - startedAt.getTime()) / 3600_000;
        const tentativa = horas >= T2_H ? 2 : 1;
        const dedupKey = `checkout_recovery_sent:${tentativa}`;

        const jaEnviado = await prisma.auditLog.findFirst({
          where: {
            organizationId: orgId,
            action: "OTHER",
            entityType: "Organization",
            description: { contains: dedupKey },
          },
          select: { id: true },
        }).catch(() => null);
        if (jaEnviado) continue;

        stats.elegiveis++;

        // Tentativa 2: conta editais novos do segmento desde o abandono
        let editaisNovos: number | undefined;
        if (tentativa === 2) {
          const kw = await prisma.pncpKeyword.findFirst({
            where: { organizationId: orgId, isActive: true },
            select: { uf: true },
          });
          const novos = await fetchPncpOpenProposals(1, kw?.uf ?? undefined, 30).catch(() => []);
          editaisNovos = novos.filter(
            (c) => c.dataPublicacaoPncp && new Date(c.dataPublicacaoPncp) >= startedAt
          ).length;
        }

        const checkoutUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? "https://www.liciteagora.com.br"}/config/plan`;

        await sendCheckoutRecoveryEmail({
          to: user.email,
          name: user.name ?? "usuário",
          attempt: tentativa as 1 | 2,
          checkoutUrl,
          editaisNovos,
        });

        await prisma.auditLog.create({
          data: {
            organizationId: orgId,
            userId: null,
            action: "OTHER",
            entityType: "Organization",
            entityId: orgId,
            description: dedupKey,
            newValues: { tentativa, horasDesdeAbandono: Math.round(horas) } as any,
          },
        }).catch(() => {});

        if (tentativa === 2) stats.enviados2++; else stats.enviados1++;
        trackFunnelEvent({
          stage: "conversion",
          event: "checkout_recovery:sent",
          organizationId: orgId,
          data: { tentativa },
        }).catch(() => {});
      } catch (err) {
        stats.errors.push(`${orgId}: ${(err as Error).message?.slice(0, 100)}`);
      }
    }

    // ── Abandono pré-cadastro: checkout:started com email, sem organizationId ─
    // checkout-signup trackeia por email porque a conta ainda não existe.
    const emailStarts = await prisma.funnelEvent.findMany({
      where: {
        event: "checkout:started",
        organizationId: null,
        email: { not: null },
        createdAt: { gte: inicioJanela, lte: fimJanela },
      },
      select: { email: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    });

    const porEmail = new Map<string, Date>();
    for (const s of emailStarts) {
      if (s.email && !porEmail.has(s.email)) porEmail.set(s.email, s.createdAt);
    }

    for (const [email, startedAt] of porEmail) {
      if (suppressed.has(email.toLowerCase())) { stats.skippedOptOut++; continue; }
      try {
        // Completou o cadastro depois? → não é abandono
        const converteu = await prisma.funnelEvent.findFirst({
          where: {
            email,
            event: { in: ["signup:complete", "checkout:completed"] },
            createdAt: { gte: startedAt },
          },
          select: { id: true },
        });
        if (converteu) { stats.suprimidos++; continue; }

        const horas = (now.getTime() - startedAt.getTime()) / 3600_000;
        const tentativa = horas >= T2_H ? 2 : 1;
        const dedupEvent = "checkout_recovery:sent";

        // Dedup via FunnelEvent (pré-cadastro não tem org para AuditLog)
        const jaEnviado = await prisma.funnelEvent.findFirst({
          where: {
            email,
            event: dedupEvent,
            createdAt: { gte: startedAt },
            data: { path: ["tentativa"], equals: tentativa },
          },
          select: { id: true },
        }).catch(() => null);
        if (jaEnviado) continue;

        stats.elegiveis++;

        const checkoutUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? "https://www.liciteagora.com.br"}/signup?from=checkout_recovery`;

        await sendCheckoutRecoveryEmail({
          to: email,
          attempt: tentativa as 1 | 2,
          checkoutUrl,
        });

        if (tentativa === 2) stats.enviados2++; else stats.enviados1++;
        trackFunnelEvent({
          stage: "conversion",
          event: dedupEvent,
          email,
          source: "checkout-recovery",
          data: { tentativa },
        }).catch(() => {});
      } catch (err) {
        stats.errors.push(`${email}: ${(err as Error).message?.slice(0, 100)}`);
      }
    }

    logger.info("[checkout-recovery] concluído");
    return NextResponse.json({ ok: true, stats });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error("[checkout-recovery] erro fatal");
    return NextResponse.json({ ok: false, error: msg.slice(0, 500) }, { status: 500 });
  }
}

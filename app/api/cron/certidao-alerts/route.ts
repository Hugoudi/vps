import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { sendCertidaoAlertEmail } from "@/lib/email";
import { logger } from "@/lib/logger";
import { checkCronAuth } from "@/lib/cron-auth";
import { EMAIL_ELIGIBLE_STATUS } from "@/lib/email-gate";

export const runtime = "nodejs";

/**
 * POST /api/cron/certidao-alerts
 *
 * Deve ser chamado diariamente (ex.: vercel.json cron ou GitHub Actions).
 * Verifica certidões próximas do vencimento conforme os diasAviso configurados,
 * envia e-mail para todos os usuários da organização e marca o status da certidão.
 */
export async function POST(request: Request) { return GET(request); }
export async function GET(request: Request) {
  const authError = checkCronAuth(request);
  if (authError) return authError;

  try {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Busca certidões de organizações elegíveis (TRIAL/ACTIVE) — SUSPENDED/CANCELLED
  // não recebem alertas por email, mas o status da certidão ainda é atualizado
  const certidoes = await prisma.certidao.findMany({
    where: {
      organization: { status: { in: [...EMAIL_ELIGIBLE_STATUS] } },
    },
    include: {
      certidaoAlert: true,
      organization: {
        include: {
          user: { where: { isActive: true }, select: { id: true, email: true, name: true } },
        },
      },
    },
  });

  let alertsCreated = 0;
  let emailsSent = 0;
  let vencidasAtualizadas = 0;

  for (const certidao of certidoes) {
    const venc = new Date(certidao.dataVencimento);
    venc.setHours(0, 0, 0, 0);
    const msPerDay = 1000 * 60 * 60 * 24;
    const daysRemaining = Math.round((venc.getTime() - today.getTime()) / msPerDay);

    // Atualiza status da certidão
    let novoStatus: "VALIDA" | "VENCENDO" | "VENCIDA" = "VALIDA";
    if (daysRemaining < 0) {
      novoStatus = "VENCIDA";
    } else if (certidao.diasAviso.some((d) => daysRemaining <= d)) {
      novoStatus = "VENCENDO";
    }

    if (certidao.status !== novoStatus) {
      await prisma.certidao.update({ where: { id: certidao.id }, data: { status: novoStatus } });
      if (novoStatus === "VENCIDA") vencidasAtualizadas++;
    }

    // Verifica se algum limiar de diasAviso foi atingido hoje
    const limiares = certidao.diasAviso.filter((d) => daysRemaining === d);
    // Envia alerta de vencida apenas uma vez (daysRemaining < 0 e não há alerta sentAtregistrado para dia 0)
    const enviarVencida = daysRemaining < 0;

    const limiaresFiltrados = enviarVencida ? [daysRemaining] : limiares;

    for (const limiar of limiaresFiltrados) {
      // Chave única: usa null para vencidas, senão usa o limiar
      const daysKey = daysRemaining < 0 ? null : limiar;

      // Verifica se já enviou alerta para este limiar
      const jaEnviado = certidao.certidaoAlert.some(
        (a) => a.daysRemaining === daysKey && a.sentAt !== null,
      );
      if (jaEnviado) continue;

      // Cria / atualiza o registro de alerta
      try {
        if (daysKey !== null) {
          await prisma.certidaoAlert.upsert({
            where: { certidaoId_daysRemaining: { certidaoId: certidao.id, daysRemaining: daysKey } },
            create: { certidaoId: certidao.id, daysRemaining: daysKey, sentAt: new Date() },
            update: { sentAt: new Date() },
          });
        } else {
          // Para vencidas, insere com daysRemaining = null (sem constraint única — pode gerar duplicata)
          // Usa a constraint única certidaoId + null via findFirst para evitar spam
          const existing = await prisma.certidaoAlert.findFirst({
            where: { certidaoId: certidao.id, daysRemaining: null, sentAt: { not: null } },
          });
          if (existing) continue;
          await prisma.certidaoAlert.create({
            data: { certidaoId: certidao.id, daysRemaining: null, sentAt: new Date() },
          });
        }
        alertsCreated++;
      } catch {
        continue; // unique constraint violation — skip
      }

      // Envia e-mail para cada usuário da organização
      for (const usr of certidao.organization.user) {
        if (!usr.email) continue;
        try {
          await sendCertidaoAlertEmail(usr.email, usr.name ?? "Usuário", {
            tipo: certidao.tipo,
            orgaoEmissor: certidao.orgaoEmissor,
            dataVencimento: certidao.dataVencimento,
            daysRemaining,
          });
          emailsSent++;
        } catch (emailErr) {
          logger.error({ err: emailErr, certidaoId: certidao.id, to: usr.email }, "Falha ao enviar alerta de certidão");
        }
      }
    }
  }

  logger.info("[cron/certidao-alerts] concluído");
  return NextResponse.json({ alertsCreated, emailsSent, vencidasAtualizadas });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error("[cron/certidao-alerts] erro fatal");
    return NextResponse.json({ ok: false, error: msg.slice(0, 500) }, { status: 500 });
  }
}

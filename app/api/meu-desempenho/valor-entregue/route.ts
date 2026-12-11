/**
 * GET /api/meu-desempenho/valor-entregue
 *
 * F1: Retorna métricas de valor entregue pelo produto ao usuário.
 * Mostra o que o LiciteAgora fez pelo cliente — para reforçar retenção.
 *
 * Retorna:
 *   - órgãos monitorados
 *   - oportunidades encontradas (total + últimos 30 dias)
 *   - valor total em oportunidades monitoradas
 *   - ATAs vencendo nos próximos 30/60 dias
 *   - contratos vencendo nos próximos 30/60 dias
 *   - concorrentes monitorados
 *   - alertas enviados (email)
 *   - dias desde signup
 */
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  const user = await getCurrentUser();
  if (!user?.organizationId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const orgId = user.organizationId;
  const now = new Date();
  const days30 = new Date(now.getTime() + 30 * 86400000);
  const days60 = new Date(now.getTime() + 60 * 86400000);
  const days30Ago = new Date(now.getTime() - 30 * 86400000);

  try {
    const [
      org,
      keywordsCount,
      notificationsTotal,
      notifications30d,
      notificationsValor,
      atasVencendo30,
      atasVencendo60,
      contratosVencendo30,
      contratosVencendo60,
      concorrentes,
      certidoesVencendo,
      bidsCount,
    ] = await Promise.all([
      prisma.organization.findUnique({
        where: { id: orgId },
        select: { createdAt: true, onboardingOrgao: true, plan: true },
      }),
      prisma.pncpKeyword.count({
        where: { organizationId: orgId, isActive: true },
      }).catch(() => 0),
      prisma.pncpNotification.count({
        where: { organizationId: orgId },
      }).catch(() => 0),
      prisma.pncpNotification.count({
        where: { organizationId: orgId, createdAt: { gte: days30Ago } },
      }).catch(() => 0),
      prisma.pncpNotification.aggregate({
        where: { organizationId: orgId, valorEstimado: { not: null } },
        _sum: { valorEstimado: true },
      }).catch(() => ({ _sum: { valorEstimado: 0 } })),
      prisma.ata.count({
        where: {
          proposal: { bid: { organizationId: orgId } },
          dataFim: { gte: now, lte: days30 },
        },
      }).catch(() => 0),
      prisma.ata.count({
        where: {
          proposal: { bid: { organizationId: orgId } },
          dataFim: { gte: now, lte: days60 },
        },
      }).catch(() => 0),
      prisma.contrato.count({
        where: { organizationId: orgId, dataFim: { gte: now, lte: days30 } },
      }).catch(() => 0),
      prisma.contrato.count({
        where: { organizationId: orgId, dataFim: { gte: now, lte: days60 } },
      }).catch(() => 0),
      prisma.licitanteProspecto.count({
        where: { organizationId: orgId, status: { not: "DESCARTADO" } },
      }).catch(() => 0),
      prisma.certidao.count({
        where: { organizationId: orgId, dataVencimento: { gte: now, lte: days30 } },
      }).catch(() => 0),
      prisma.bid.count({
        where: { organizationId: orgId },
      }).catch(() => 0),
    ]);

    const daysSinceSignup = org?.createdAt
      ? Math.floor((now.getTime() - org.createdAt.getTime()) / 86400000)
      : 0;

    return NextResponse.json({
      ok: true,
      diasDesdeSignup: daysSinceSignup,
      plano: org?.plan ?? "FREE",
      orgaoOnboarding: org?.onboardingOrgao ?? null,
      orgaosMonitorados: keywordsCount,
      oportunidadesEncontradas: notificationsTotal,
      oportunidadesUltimos30d: notifications30d,
      valorMonitorado: notificationsValor._sum?.valorEstimado ?? 0,
      atasVencendo30d: atasVencendo30,
      atasVencendo60d: atasVencendo60,
      contratosVencendo30d: contratosVencendo30,
      contratosVencendo60d: contratosVencendo60,
      concorrentesMonitorados: concorrentes,
      certidoesVencendo30d: certidoesVencendo,
      licitacoesSalvas: bidsCount,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg.slice(0, 200) }, { status: 500 });
  }
}

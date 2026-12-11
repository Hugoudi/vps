/**
 * GET /api/pncp-notifications/stats
 *
 * Métricas REAIS do radar da org logada — alimenta o hero do dashboard.
 * Diferente do GET / (listagem global deduplicada por pncpId), aqui conta
 * apenas as oportunidades que casaram com as keywords DESTA organização,
 * deduplicadas por pncpId (um edital que bate em 2 keywords conta 1x).
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET() {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;

  const organizationId = user.organizationId;
  if (!organizationId) {
    return NextResponse.json({ error: "Organização não encontrada" }, { status: 404 });
  }

  const now = new Date();
  const hoje = new Date(now); hoje.setHours(0, 0, 0, 0);
  const em48h = new Date(now.getTime() + 48 * 3600_000);

  // Cada query é um groupBy por pncpId — conta editais únicos, não linhas.
  const [novosHoje, naoLidas, abertas, fecham48h, keywordsAtivas, semFiltroUf, org, onboardingNovos] = await Promise.all([
    prisma.pncpNotification.groupBy({
      by: ["pncpId"],
      where: { organizationId, createdAt: { gte: hoje } },
    }),
    prisma.pncpNotification.groupBy({
      by: ["pncpId"],
      where: { organizationId, isRead: false },
    }),
    prisma.pncpNotification.groupBy({
      by: ["pncpId"],
      where: {
        organizationId,
        OR: [
          { dataEncerramentoProposta: { gte: now } },
          { dataEncerramentoProposta: null },
        ],
      },
      _max: { valorEstimado: true },
    }),
    prisma.pncpNotification.groupBy({
      by: ["pncpId"],
      where: {
        organizationId,
        dataEncerramentoProposta: { gte: now, lte: em48h },
      },
    }),
    prisma.pncpKeyword.count({
      where: { organizationId, isActive: true },
    }),
    // Radar "Brasil todo": keywords sem filtro geo são as que geram
    // a mangueira de resultados — alimenta o banner de refinamento.
    prisma.pncpKeyword.count({
      where: { organizationId, isActive: true, uf: null, cidade: null },
    }),
    prisma.organization.findUnique({
      where: { id: organizationId },
      select: { onboardingUf: true },
    }),
    // Editais que o radar encontrou AUTOMATICAMENTE no signup — o "aha" do
    // primeiro acesso. Some sozinho quando o usuário lê (isRead=false).
    prisma.pncpNotification.count({
      where: { organizationId, isRead: false, tags: { has: "onboarding" } },
    }),
  ]);

  // Soma o MAIOR valorEstimado de cada edital aberto — nunca soma o mesmo
  // edital duas vezes nem infla com valores de linhas duplicadas.
  const valorAberto = abertas.reduce((sum, g) => sum + (g._max.valorEstimado ?? 0), 0);

  return NextResponse.json({
    novosHoje:      novosHoje.length,
    naoLidas:       naoLidas.length,
    abertas:        abertas.length,
    fecham48h:      fecham48h.length,
    valorAberto,
    keywordsAtivas,
    semFiltroUf,
    orgUf: org?.onboardingUf ?? null,
    onboardingNovos,
  });
}

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";

export async function GET() {
  try {
    const user = await getCurrentUser();

    if (!user || !user.isActive) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const currentUser: any = user;
    const orgId = currentUser.organizationId ?? null;
    const isAdmin = currentUser.role === "ADMIN";
    const canViewHomeBids = currentUser.canViewHomeBids ?? true;
    const canViewHomeAtas = currentUser.canViewHomeAtas ?? true;
    const canViewHomeProposals = currentUser.canViewHomeProposals ?? true;
    const canViewHomeCommitments = currentUser.canViewHomeCommitments ?? true;
    const canViewHomeExpiredAtas = currentUser.canViewHomeExpiredAtas ?? true;
    const canViewHomeExpiringSoonAtas = currentUser.canViewHomeExpiringSoonAtas ?? true;

    const canViewBids = isAdmin || (currentUser.canViewBids && canViewHomeBids);
    const canViewAtas = isAdmin || (currentUser.canViewAtas && canViewHomeAtas);
    const canViewProposals =
      isAdmin || (currentUser.canViewProposals && canViewHomeProposals);
    const canViewCommitments =
      isAdmin || (currentUser.canViewCommitments && canViewHomeCommitments);
    const canViewExpiredAtas =
      isAdmin || (currentUser.canViewAtas && canViewHomeExpiredAtas);
    const canViewExpiringSoonAtas =
      isAdmin || (currentUser.canViewAtas && canViewHomeExpiringSoonAtas);
    const canViewCommitmentsAlerts =
      isAdmin || (currentUser.canViewCommitments && canViewHomeCommitments);

    // Encontrar ATAs vencidas (dataFim < hoje)
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Encontrar ATAs que vencem em breve (próximos 7 dias)
    const sevenDaysLater = new Date(today);
    sevenDaysLater.setDate(sevenDaysLater.getDate() + 7);

    const [bidsCount, atasCount, commitmentsCount, proposalsCount, expiredAtas, expiringSoonAtas, overdueCommitments, dueSoonCommitments] =
      await Promise.all([
        canViewBids ? Promise.all([
          prisma.licitacoes.count({ where: orgId ? { importJob: { organizationId: orgId } } : undefined }),
          prisma.bid.count({ where: orgId ? { organizationId: orgId } : undefined }),
        ]).then(([licCount, bidCount]) => licCount + bidCount) : Promise.resolve(0),
        canViewAtas ? prisma.ata.count({ where: orgId ? { proposal: { bid: { organizationId: orgId } } } : undefined }) : Promise.resolve(0),
        canViewCommitments ? prisma.commitment.count({ where: orgId ? { ata: { proposal: { bid: { organizationId: orgId } } } } : undefined }) : Promise.resolve(0),
        canViewProposals ? prisma.proposal.count({ where: orgId ? { bid: { organizationId: orgId } } : undefined }) : Promise.resolve(0),
        canViewExpiredAtas
          ? prisma.ata.count({
              where: {
                ...(orgId ? { proposal: { bid: { organizationId: orgId } } } : {}),
                dataFim: {
                  lt: today,
                },
                status: "ATIVA",
              },
            })
          : Promise.resolve(0),
        canViewExpiringSoonAtas
          ? prisma.ata.count({
              where: {
                ...(orgId ? { proposal: { bid: { organizationId: orgId } } } : {}),
                dataFim: {
                  gte: today,
                  lte: sevenDaysLater,
                },
                status: "ATIVA",
              },
            })
          : Promise.resolve(0),
        // Empenhos pendentes com dataEntrega vencida
        canViewCommitmentsAlerts
          ? prisma.commitment.count({
              where: {
                ...(orgId ? { ata: { proposal: { bid: { organizationId: orgId } } } } : {}),
                status: "pendente",
                dataEntrega: { lt: today },
              },
            })
          : Promise.resolve(0),
        // Empenhos pendentes com dataEntrega nos próximos 7 dias
        canViewCommitmentsAlerts
          ? prisma.commitment.count({
              where: {
                ...(orgId ? { ata: { proposal: { bid: { organizationId: orgId } } } } : {}),
                status: "pendente",
                dataEntrega: { gte: today, lte: sevenDaysLater },
              },
            })
          : Promise.resolve(0),
      ]);

    return NextResponse.json({
      bids: bidsCount,
      atas: atasCount,
      commitments: commitmentsCount,
      proposals: proposalsCount,
      expiredAtas,
      expiringSoonAtas,
      overdueCommitments,
      dueSoonCommitments,
    });
  } catch (error) {
    console.error("Erro ao buscar estatísticas:", error);
    return NextResponse.json(
      { error: "Erro ao buscar estatísticas" },
      { status: 500 }
    );
  }
}

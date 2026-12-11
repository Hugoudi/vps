import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [user, err] = await requirePermission("canViewProposals");
    if (err) return err;

    const { id } = await params;

    const proposal = await prisma.proposal.findFirst({
      where: user.isSuperAdmin
        ? { id }
        : { id, bid: { organizationId: user.organizationId ?? null } },
      select: { id: true },
    });

    if (!proposal) {
      return NextResponse.json({ error: "Proposta não encontrada" }, { status: 404 });
    }

    const items = await prisma.proposalItem.findMany({
      where: { proposalId: id },
      select: {
        id: true,
        descricaoItem: true,
        valorUnitario: true,
        valorOrcado: true,
        valorTotal: true,
        vlrUnitMinimo: true,
      },
    });

    console.log("📋 Itens salvos no banco:");
    items.forEach((item, idx) => {
      console.log(`Item ${idx + 1}:`, {
        descricao: item.descricaoItem,
        valorUnitario: item.valorUnitario,
        valorOrcado: item.valorOrcado,
        valorTotal: item.valorTotal,
        vlrUnitMinimo: item.vlrUnitMinimo,
      });
    });

    return NextResponse.json({ items });
  } catch (error) {
    console.error("Erro:", error);
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

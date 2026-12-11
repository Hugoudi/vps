import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ proposalId: string }> }
) {
  try {
    const [user, permErr] = await requirePermission("canDeleteAtas");
    if (permErr) return permErr;

    const { proposalId } = await params;

    // Encontrar a ATA para esta proposta
    const ata = await prisma.ata.findFirst({
      where: user.isSuperAdmin
        ? { proposalId }
        : { proposalId, proposal: { bid: { organizationId: user.organizationId ?? null } } },
    });

    if (!ata) {
      return NextResponse.json(
        { error: "ATA não encontrada para esta proposta" },
        { status: 404 }
      );
    }

    // Deletar a ATA (cascata automática vai deletar empenhos, itens, alertas, deliveries)
    await prisma.ata.delete({
      where: { id: ata.id },
    });

    console.log(`✅ ATA ${ata.id} excluída com sucesso (com cascata automática)`);

    return NextResponse.json({ message: "ATA deletada com sucesso" });
  } catch (error) {
    console.error("Erro ao deletar ATA:", error);
    return NextResponse.json(
      { error: "Erro ao deletar ATA" },
      { status: 500 }
    );
  }
}

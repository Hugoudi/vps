import { NextResponse, NextRequest } from "next/server";

export const dynamic = "force-dynamic";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const [user, permErr] = await requirePermission("canEditAtas");
    if (permErr) return permErr;

    const { items } = await request.json();
    
    const resolvedParams = await Promise.resolve(params);
    const ataId = resolvedParams.id;

    if (!ataId) {
      return NextResponse.json(
        { error: "ID da ATA não encontrado" },
        { status: 400 }
      );
    }

    if (!items || !Array.isArray(items)) {
      return NextResponse.json(
        { error: "Items inválidos" },
        { status: 400 }
      );
    }

    const ata = await prisma.ata.findFirst({
      where: user.isSuperAdmin
        ? { id: ataId }
        : { id: ataId, proposal: { bid: { organizationId: user.organizationId ?? null } } },
      select: { id: true, ataItem: { select: { id: true } } },
    });

    if (!ata) {
      return NextResponse.json(
        { error: "ATA não encontrada" },
        { status: 404 }
      );
    }

    const validItemIds = new Set(ata.ataItem.map((item) => item.id));

    // Atualizar cada item
    for (const item of items) {
      const { itemId, marca, modelo } = item;

      if (!validItemIds.has(itemId)) {
        return NextResponse.json(
          { error: `Item ${itemId} não pertence à ATA informada` },
          { status: 400 }
        );
      }
      
      const updateData: any = {};
      if (marca !== undefined) updateData.marca = marca;
      if (modelo !== undefined) updateData.modelo = modelo;

      await prisma.ataItem.update({
        where: { id: itemId },
        data: updateData,
      });
    }

    return NextResponse.json({
      success: true,
      message: "Itens atualizados com sucesso",
    });
  } catch (error) {
    console.error("Erro ao atualizar itens da ATA:", error);
    return NextResponse.json(
      { error: "Erro ao atualizar itens da ATA" },
      { status: 500 }
    );
  }
}

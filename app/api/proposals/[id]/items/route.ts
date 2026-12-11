import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
import { captureFromProposal } from "@/lib/market-price";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [user, err] = await requirePermission("canEditProposals");
    if (err) return err;

    const { id } = await params;
    const { items } = await request.json();

    if (!items || !Array.isArray(items)) {
      return NextResponse.json(
        { error: "Items array is required" },
        { status: 400 }
      );
    }

    // Verify that proposal exists
    const proposal = await prisma.proposal.findFirst({
      where: user.isSuperAdmin
        ? { id }
        : { id, bid: { organizationId: user.organizationId ?? null } },
      include: { proposalItem: true },
    });

    if (!proposal) {
      return NextResponse.json(
        { error: "Proposta não encontrada" },
        { status: 404 }
      );
    }

    const toNumberOrNull = (value: unknown) => {
      if (value === undefined) return undefined;
      if (value === null || value === "") return null;
      const normalized =
        typeof value === "string"
          ? value.replace(/\./g, "").replace(",", ".")
          : value;
      const parsed = Number(normalized);
      return Number.isFinite(parsed) ? parsed : null;
    };

    // Update each item
    const updatedItems = await Promise.all(
      items.map(async (item: {
        itemId: string;
        loteItem?: string;
        codigoItem?: string;
        descricaoItem?: string;
        quantidadeItem?: string | number | null;
        valorOrcado?: string | number | null;
        valorUnitario?: string | number | null;
        marca?: string;
        modelo?: string;
        valorCotacao?: string | number | null;
        vlrUnitMinimo?: string | number | null;
        link?: string;
      }) => {
        // Verify that item belongs to this proposal
        const existingItem = proposal.proposalItem.find((i) => i.id === item.itemId);
        if (!existingItem) {
          throw new Error(`Item ${item.itemId} não encontrado nesta proposta`);
        }

        // Update the item
        const updated = await prisma.proposalItem.update({
          where: { id: item.itemId },
          data: {
            loteItem: item.loteItem !== undefined ? item.loteItem : undefined,
            codigoItem: item.codigoItem !== undefined ? item.codigoItem : undefined,
            descricaoItem: item.descricaoItem !== undefined ? item.descricaoItem : undefined,
            quantidadeItem: toNumberOrNull(item.quantidadeItem),
            valorOrcado: toNumberOrNull(item.valorOrcado),
            valorUnitario: toNumberOrNull(item.valorUnitario),
            marca: item.marca !== undefined ? item.marca : undefined,
            modelo: item.modelo !== undefined ? item.modelo : undefined,
            valorCotacao: toNumberOrNull(item.valorCotacao),
            vlrUnitMinimo: toNumberOrNull(item.vlrUnitMinimo),
            link: item.link !== undefined ? item.link : undefined,
          },
        });

        return updated;
      })
    );

    // Captura silenciosa de preços — fire-and-forget
    captureFromProposal(id).catch(() => {});

    return NextResponse.json(
      { success: true, items: updatedItems },
      { status: 200 }
    );
  } catch (error) {
    console.error("Erro ao atualizar itens da proposta:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erro ao salvar alterações" },
      { status: 500 }
    );
  }
}

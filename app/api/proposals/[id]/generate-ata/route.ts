import { NextResponse, NextRequest } from "next/server";

export const dynamic = "force-dynamic";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const [user, err] = await requirePermission("canCreateAtas");
    if (err) return err;

    const { itemIds, numero, data } = await request.json();
    
    // Aguardar params em caso de Promise (Next.js 15+)
    const resolvedParams = await Promise.resolve(params);
    const proposalId = resolvedParams.id;

    if (!proposalId) {
      return NextResponse.json(
        { error: "ID da proposta não encontrado" },
        { status: 400 }
      );
    }

    if (!itemIds || itemIds.length === 0) {
      return NextResponse.json(
        { error: "Nenhum item selecionado" },
        { status: 400 }
      );
    }

    if (!numero || !data) {
      return NextResponse.json(
        { error: "Número e data da ATA são obrigatórios" },
        { status: 400 }
      );
    }

    // Buscar a proposta
    const orgId = user.organizationId ?? undefined;
    const proposal = await prisma.proposal.findFirst({
      where: user.isSuperAdmin
        ? { id: proposalId }
        : {
            id: proposalId,
            OR: [
              { bid: { organizationId: orgId } },
              {
                bid: {
                  organizationId: null,
                  licitacoes: { importJob: { organizationId: orgId } },
                },
              },
            ],
          },
      include: {
        bid: true,
        proposalItem: true,
      },
    });

    if (!proposal) {
      return NextResponse.json(
        { error: "Proposta não encontrada" },
        { status: 404 }
      );
    }

    // Validar se os itens existem e pertencem à proposta
    const selectedItems = proposal.proposalItem.filter((item: any) =>
      itemIds.includes(item.id)
    );

    if (selectedItems.length === 0) {
      return NextResponse.json(
        { error: "Nenhum item válido encontrado" },
        { status: 400 }
      );
    }

    // Buscar os BidItems relacionados aos itens da proposta
    const bidItemsData = await prisma.proposalItem.findMany({
      where: {
        id: { in: selectedItems.map((item: any) => item.id) },
      },
      include: {
        bidItem: true,
      },
    });

    console.log("Items encontrados:", bidItemsData.length);
    console.log("Items data:", JSON.stringify(bidItemsData, null, 2));

    // Se não há bidItems, precisa criar primeiro
    const ataItemsData: any[] = [];

    for (const proposalItem of bidItemsData) {
      if (proposalItem.bidItemId) {
        // Se tem bidItemId, usa direto
        ataItemsData.push({
          bidItemId: proposalItem.bidItemId,
          quantidadeContratada: proposalItem.quantidadeItem || 0,
          valorUnitario: proposalItem.valorCotacao || proposalItem.valorUnitario || 0,
          marca: proposalItem.marca,
          modelo: proposalItem.modelo,
        });
      } else {
        // Se não tem bidItemId, cria um BidItem primeiro
        const newBidItem = await prisma.bidItem.create({
          data: {
            bidId: proposal.bid.id,
            description: proposalItem.descricaoItem || "Item",
            quantity: proposalItem.quantidadeItem || 0,
            unit: "UN",
            referencePrice: proposalItem.valorOrcado || 0,
          },
        });

        ataItemsData.push({
          bidItemId: newBidItem.id,
          quantidadeContratada: proposalItem.quantidadeItem || 0,
          valorUnitario: proposalItem.valorCotacao || proposalItem.valorUnitario || 0,
          marca: proposalItem.marca,
          modelo: proposalItem.modelo,
        });
      }
    }

    console.log("ATA Items a criar:", JSON.stringify(ataItemsData, null, 2));

    // Criar a ATA com os itens selecionados
    const ata = await prisma.ata.create({
      data: {
        proposalId,
        numero,
        dataRegistro: new Date(data),
        status: "ATIVA",
        dataInicio: new Date(),
        dataFim: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000), // 1 ano a partir de hoje
        ataItem: {
          create: ataItemsData,
        },
      },
      include: {
        ataItem: {
          include: {
            bidItem: true,
          },
        },
      },
    });

    const { ataItem: createdItems, ...ataRest } = ata;
    return NextResponse.json(
      {
        success: true,
        ata: { ...ataRest, items: createdItems },
        message: `ATA gerada com sucesso com ${createdItems.length} itens`,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Erro ao gerar ATA:", error);
    return NextResponse.json(
      { error: "Erro ao gerar ATA" },
      { status: 500 }
    );
  }
}

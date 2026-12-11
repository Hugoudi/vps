import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resolveCompanyNameByDate(input: {
  bidCompanyName?: string | null;
  bidUpdatedAt?: Date | null;
  importCompanyName?: string | null;
  importUpdatedAt?: Date | null;
}) {
  const bidCompanyName = input.bidCompanyName || null;
  const importCompanyName = input.importCompanyName || null;
  const bidUpdatedAt = input.bidUpdatedAt ? input.bidUpdatedAt.getTime() : null;
  const importUpdatedAt = input.importUpdatedAt ? input.importUpdatedAt.getTime() : null;

  if (bidCompanyName && importCompanyName) {
    if (bidCompanyName === importCompanyName) return bidCompanyName;
    if (bidUpdatedAt !== null && importUpdatedAt !== null) {
      return bidUpdatedAt >= importUpdatedAt ? bidCompanyName : importCompanyName;
    }
    return bidCompanyName;
  }

  return bidCompanyName || importCompanyName || null;
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, err] = await requirePermission("canViewProposals");
    if (err) return err;
    const { id } = await params;
    const proposalScope = user.isSuperAdmin
      ? { id }
      : {
          id,
          OR: [
            { bid: { organizationId: user.organizationId ?? null } },
            { bid: { organizationId: null, licitacoes: { importJob: { organizationId: user.organizationId ?? null } } } },
          ],
        };
    const proposal = await prisma.proposal.findFirst({
      where: proposalScope,
      include: {
        bid: {
          select: {
            id: true,
            licitacaoId: true,
            updatedAt: true,
            orgao: true,
            organizationId: true,
            numeroProcesso: true,
            numeroEdital: true,
            title: true,
            openDate: true,
            company: {
              select: {
                name: true,
              },
            },
            licitacoes: {
              select: {
                importJob: {
                  select: {
                    updatedAt: true,
                    company: {
                      select: {
                        name: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
        proposalItem: {
          include: {
            bidItem: true,
          },
        },
        ata: {
          select: {
            id: true,
            numero: true,
            status: true,
          },
        },
      },
    });

    if (!proposal) {
      return NextResponse.json({ error: "Proposta não encontrada" }, { status: 404 });
    }

    const companyName = resolveCompanyNameByDate({
      bidCompanyName: proposal.bid?.company?.name,
      bidUpdatedAt: proposal.bid?.updatedAt,
      importCompanyName: proposal.bid?.licitacoes?.importJob?.company?.name,
      importUpdatedAt: proposal.bid?.licitacoes?.importJob?.updatedAt,
    });

    // Remapeia para o formato legado esperado pelo frontend
    const { proposalItem, ata, ...proposalRest } = proposal;
    const { licitacoes, ...bidRest } = proposal.bid;

    const proposalWithResolvedCompany = {
      ...proposalRest,
      items: proposalItem.map((item) => ({
        ...item,
        quantidadeItem: item.quantidadeItem ?? item.bidItem?.quantity ?? null,
      })),
      atas: ata,
      bid: {
        ...bidRest,
        licitacao: licitacoes,
        company: {
          name: companyName || null,
        },
      },
    };

    return NextResponse.json({ proposal: proposalWithResolvedCompany });
  } catch (error) {
    console.error("Erro ao buscar proposta:", error);
    return NextResponse.json({ error: "Erro ao buscar proposta" }, { status: 500 });
  }
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, permErr] = await requirePermission("canEditProposals");
    if (permErr) return permErr;
    const { id } = await params;
    const body = await req.json();
    const { items } = body;

    if (!Array.isArray(items)) {
      return NextResponse.json({ error: "Lista de itens inválida" }, { status: 400 });
    }

    const proposalScope = user.isSuperAdmin
      ? { id }
      : {
          id,
          OR: [
            { bid: { organizationId: user.organizationId ?? null } },
            { bid: { organizationId: null, licitacoes: { importJob: { organizationId: user.organizationId ?? null } } } },
          ],
        };

    const proposal = await prisma.proposal.findFirst({
      where: proposalScope,
      select: {
        id: true,
        bidId: true,
        status: true,
        proposalItem: { select: { id: true } },
      },
    });

    if (!proposal) {
      return NextResponse.json({ error: "Proposta não encontrada" }, { status: 404 });
    }

    const existingItemIds = new Set(proposal.proposalItem.map((item) => item.id));
    const newItemBidIds = Array.from(
      new Set(
        items
          .filter((item) => typeof item?.id === "string" && item.id.startsWith("new-") && typeof item.bidItemId === "string")
          .map((item) => item.bidItemId)
      )
    );

    if (newItemBidIds.length > 0) {
      const validBidItems = await prisma.bidItem.findMany({
        where: {
          id: { in: newItemBidIds },
          bidId: proposal.bidId,
        },
        select: { id: true },
      });

      if (validBidItems.length !== newItemBidIds.length) {
        return NextResponse.json({ error: "Um ou mais itens de licitação são inválidos para esta proposta" }, { status: 400 });
      }
    }

    // Atualizar cada item da proposta
    for (const item of items) {
      if (item.id.startsWith("new-")) {
        // Criar novo item
        await prisma.proposalItem.create({
          data: {
            proposalId: id,
            bidItemId: item.bidItemId,
            loteItem: item.loteItem,
            codigoItem: item.codigoItem,
            descricaoItem: item.descricaoItem,
            quantidadeItem: item.quantidadeItem,
            valorOrcado: item.valorOrcado,
            valorUnitario: item.valorUnitario,
            marca: item.marca,
            modelo: item.modelo,
            vlrUnitMinimo: item.vlrUnitMinimo,
            lanceAuto: item.lanceAuto,
            valorIntervaloMinimo: item.valorIntervaloMinimo,
            valorTotal: item.valorTotal,
            valorCotacao: item.valorCotacao,
            link: item.link,
          },
        });
      } else {
        if (!existingItemIds.has(item.id)) {
          return NextResponse.json({ error: `Item ${item.id} não pertence a esta proposta` }, { status: 400 });
        }

        // Atualizar item existente
        await prisma.proposalItem.update({
          where: { id: item.id },
          data: {
            loteItem: item.loteItem,
            codigoItem: item.codigoItem,
            descricaoItem: item.descricaoItem,
            quantidadeItem: item.quantidadeItem,
            valorOrcado: item.valorOrcado,
            valorUnitario: item.valorUnitario,
            marca: item.marca,
            modelo: item.modelo,
            vlrUnitMinimo: item.vlrUnitMinimo,
            lanceAuto: item.lanceAuto,
            valorIntervaloMinimo: item.valorIntervaloMinimo,
            valorTotal: item.valorTotal,
            valorCotacao: item.valorCotacao,
            link: item.link,
          },
        });
      }
    }

    // Log de atualização de proposta
    if (user?.id) {
      await createAuditLog({
        userId: user.id,
        organizationId: user?.organizationId ?? undefined,
        action: "PROPOSAL_UPDATED",
        entityType: "Proposal",
        entityId: id,
        description: `Proposta atualizada com ${items.length} itens`,
        oldValues: { status: proposal.status },
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Erro ao atualizar proposta:", error);
    return NextResponse.json({ error: "Erro ao atualizar proposta" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, permErr] = await requirePermission("canDeleteProposals");
    if (permErr) return permErr;
    const { id } = await params;
    const proposalScope = user.isSuperAdmin
      ? { id }
      : {
          id,
          OR: [
            { bid: { organizationId: user.organizationId ?? null } },
            { bid: { organizationId: null, licitacoes: { importJob: { organizationId: user.organizationId ?? null } } } },
          ],
        };
    
    // Verificar se a proposta existe
    const proposal = await prisma.proposal.findFirst({
      where: proposalScope,
      select: { id: true, bid: { select: { numeroEdital: true } } },
    });

    if (!proposal) {
      return NextResponse.json({ error: "Proposta não encontrada" }, { status: 404 });
    }

    // Deletar a proposta (cascata automática vai deletar ATA, empenhos, itens, etc)
    await prisma.proposal.delete({
      where: { id },
    });

    // Log de exclusão de proposta
    if (user?.id) {
      await createAuditLog({
        userId: user.id,
        organizationId: user?.organizationId ?? undefined,
        action: "PROPOSAL_DELETED",
        entityType: "Proposal",
        entityId: id,
        description: `Proposta excluída da licitação ${proposal.bid?.numeroEdital || "N/A"}`,
        oldValues: { id: proposal.id },
      });
    }

    console.log(`✅ Proposta ${id} excluída com sucesso (com cascata automática)`);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Erro ao excluir proposta:", error);
    return NextResponse.json({ error: "Erro ao excluir proposta" }, { status: 500 });
  }
}

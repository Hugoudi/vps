import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { canUseProposals } from "@/lib/plan-gates";

export const runtime = "nodejs";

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

export async function GET(request: Request) {
  try {
    const [user, err] = await requirePermission("canViewProposals");
    if (err) return err;
    const orgId = user.organizationId ?? null;
    const { searchParams } = new URL(request.url);
    const bidId = searchParams.get("bidId");
    const page = Math.max(1, parseInt(searchParams.get("page") || "1"));
    const limit = Math.min(200, Math.max(1, parseInt(searchParams.get("limit") || "200")));
    const skip = (page - 1) * limit;

    const orgScope = orgId
      ? {
          OR: [
            { bid: { organizationId: orgId } },
            { bid: { organizationId: null, licitacoes: { importJob: { organizationId: orgId } } } },
          ],
        }
      : undefined;

    const whereClause = bidId
      ? {
          AND: [
            { bid: { id: bidId } },
            ...(orgScope ? [orgScope] : []),
          ],
        }
      : orgScope;

    const [proposals, total] = await Promise.all([
      prisma.proposal.findMany({
      where: whereClause,
      include: {
        bid: {
          select: {
            id: true,
            updatedAt: true,
            orgao: true,
            numeroProcesso: true,
            numeroEdital: true,
            title: true,
            openDate: true,
            closeDate: true,
            company: {
              select: {
                name: true,
              },
            },
            bidItem: {
              select: {
                quantity: true,
                referencePrice: true,
              },
            },
            licitacoes: {
              select: {
                bloco1_identificacao: true,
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
          select: {
            id: true,
            codigoItem: true,
            quantidadeItem: true,
            valorOrcado: true,
            valorUnitario: true,
            valorCotacao: true,
            valorTotal: true,
            marca: true,
            modelo: true,
            bidItemId: true,
            bidItem: {
              select: {
                description: true,
                unit: true,
                quantity: true,
                referencePrice: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      skip,
    }),
      prisma.proposal.count({ where: whereClause }),
    ]);

    // Calcular valor total de cada proposta e valor orçado
    const proposalsWithTotal = proposals.map(proposal => {
      const totalValue = proposal.proposalItem.reduce((sum, item) => {
        // Usar valorOrcado (preço de referência da licitação) × quantidadeItem
        const unitPrice = item.valorOrcado || item.valorCotacao || item.valorUnitario || item.bidItem?.referencePrice || 0;
        const quantity = item.quantidadeItem || item.bidItem?.quantity || 0;
        const itemTotal = unitPrice * quantity;
        return sum + itemTotal;
      }, 0);
      
      const companyName = resolveCompanyNameByDate({
        bidCompanyName: proposal.bid?.company?.name,
        bidUpdatedAt: proposal.bid?.updatedAt,
        importCompanyName: proposal.bid?.licitacoes?.importJob?.company?.name,
        importUpdatedAt: proposal.bid?.licitacoes?.importJob?.updatedAt,
      });

      // Remapeia para o formato legado esperado pelo frontend
      const { proposalItem, ...proposalRest } = proposal;
      const { bidItem, licitacoes, ...bidRest } = proposal.bid;

      return {
        ...proposalRest,
        items: proposalItem,
        totalValue,
        bid: {
          ...bidRest,
          items: bidItem,
          licitacao: licitacoes,
          company: {
            name: companyName || null,
          },
        },
      };
    });

    return NextResponse.json({ proposals: proposalsWithTotal, total, page, limit, totalPages: Math.ceil(total / limit) });
  } catch (error) {
    console.error("Erro ao buscar propostas:", error);
    return NextResponse.json({ error: "Erro ao buscar propostas" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const [user, permErr] = await requirePermission("canCreateProposals");
    if (permErr) return permErr;

    // Verificar plano: propostas disponíveis a partir do plano LICITANTE
    if (user.organizationId) {
      const org = await prisma.organization.findUnique({ where: { id: user.organizationId }, select: { plan: true } });
      if (org && !canUseProposals(org.plan as any)) {
        return NextResponse.json({ error: "Geração de propostas disponível a partir do plano Licitante. Faça upgrade em /config/plan." }, { status: 403 });
      }
    }

    const body = await req.json();
    const { bidId, items, observacao } = body;

    console.log('POST /api/proposals - bidId:', bidId, 'items:', items?.length || 0);

    if (!bidId) {
      console.error('bidId não fornecido');
      return NextResponse.json({ error: "bidId é obrigatório" }, { status: 400 });
    }

    // Verificar se a licitação/bid existe
    const bid = await prisma.bid.findUnique({
      where: { id: bidId },
    });

    console.log('Bid encontrado:', bid?.id, bid?.numeroEdital);

    if (!bid) {
      console.error('Bid não encontrado:', bidId);
      return NextResponse.json({ error: "Licitação não encontrada" }, { status: 404 });
    }

    console.log('Criando proposta para bid:', bid.id);

    // Criar proposta
    const proposal = await prisma.proposal.create({
      data: {
        bidId: bid.id,
        status: "EM_PREPARACAO",
        observacao: observacao || null,
        proposalItem: items && items.length > 0 ? {
          create: items.map((item: any) => ({
            codigoItem: item.item,
            descricaoItem: item.descricao,
            quantidadeItem: parseFloat(item.quantidade) || 0,
            valorOrcado: parseFloat(item.valorOrcado) || 0,
            valorUnitario: parseFloat(item.valorUnitario) || 0,
            valorCotacao: parseFloat(item.valorVenda) || 0,
            valorTotal: parseFloat(item.valorVenda) || 0,
            marca: item.marca,
            modelo: item.modelo,
            loteItem: item.lote,
            link: item.link,
            vlrUnitMinimo: parseFloat(item.custo) || 0,
          })),
        } : undefined,
      },
      include: {
        bid: {
          select: {
            id: true,
            orgao: true,
            numeroEdital: true,
            numeroProcesso: true,
            title: true,
          },
        },
        proposalItem: true,
      },
    });

    console.log('Proposta criada com sucesso:', proposal.id);

    // Log de criação de proposta
    if (user?.id) {
      await createAuditLog({
        userId: user.id,
        organizationId: user.organizationId ?? undefined,
        action: "PROPOSAL_CREATED",
        entityType: "Proposal",
        entityId: proposal.id,
        description: `Proposta criada com ${items?.length || 0} itens para licitação ${bid.numeroEdital || "N/A"}`,
        newValues: { id: proposal.id, status: proposal.status, itemsCount: items?.length || 0 },
      });
    }

    const { proposalItem: createdItems, ...proposalRest } = proposal;
    return NextResponse.json({ proposal: { ...proposalRest, items: createdItems } }, { status: 201 });
  } catch (error) {
    console.error("Erro ao criar proposta:", error);
    return NextResponse.json({ error: "Erro ao criar proposta", details: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

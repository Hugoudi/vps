import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { captureFromAta } from "@/lib/market-price";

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

const bodySchema = z.object({
  proposalId: z.string(),
  dataInicio: z.string(),
  dataFim: z.string(),
  diasAviso: z.array(z.number()).optional(),
  itemIds: z.array(z.string()).optional(), // IDs dos ProposalItems selecionados
});

export async function GET(request: Request) {
  try {
    const [user, err] = await requirePermission("canViewAtas");
    if (err) return err;
    const orgId = user.organizationId ?? null;

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10));
    const limit = Math.min(200, Math.max(1, parseInt(searchParams.get("limit") ?? "100", 10)));
    const skip = (page - 1) * limit;

    // Busca CNPJ da organização primeiro (necessário para as queries de contratos)
    const org = orgId ? await prisma.organization.findUnique({
      where: { id: orgId },
      select: { cnpj: true }
    }) : null;

    // Busca contratos do PNCP (últimos 2 anos) — ATAs, contratos e empenhos
    const since = new Date(Date.now() - 730 * 24 * 60 * 60 * 1000);
    const cnpjClean = org?.cnpj?.replace(/\D/g, "") ?? null;

    // As 2 queries de contratos são independentes entre si — rodam em paralelo
    const [contratosPncp, contratosPorTipo] = await Promise.all([
      cnpjClean ? prisma.pncpContratoCache.findMany({
        where: {
          cnpjFornecedor: cnpjClean,
          dataPublicacao: { gte: since },
        },
        orderBy: { dataPublicacao: "desc" },
        take: 2000,
      }) : Promise.resolve([]),
      cnpjClean ? prisma.pncpContratoCache.groupBy({
        by: ["tipoContratoId"],
        where: {
          cnpjFornecedor: cnpjClean,
          dataPublicacao: { gte: since },
        },
        _count: { _all: true },
        _sum: { valorGlobal: true },
      }) : Promise.resolve([]),
    ]);

    const resumoContratos = {
      total: contratosPorTipo.reduce((s, t) => s + t._count._all, 0),
      valorTotal: contratosPorTipo.reduce((s, t) => s + (t._sum.valorGlobal ?? 0), 0),
      porTipo: contratosPorTipo.map((t) => ({
        tipoContratoId: t.tipoContratoId,
        quantidade: t._count._all,
        valorTotal: t._sum.valorGlobal ?? 0,
      })),
    };

    const [atas, total] = await prisma.$transaction([
      prisma.ata.findMany({
        where: orgId
          ? {
              proposal: {
                bid: {
                  OR: [
                    { organizationId: orgId },
                    {
                      organizationId: null,
                      licitacoes: { importJob: { organizationId: orgId } },
                    },
                  ],
                },
              },
            }
          : undefined,
        include: {
        proposal: {
          select: {
            id: true,
            _count: {
              select: {
                proposalItem: true,
              },
            },
            bid: {
              include: {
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
          },
        },
        commitment: {
          select: {
            id: true,
          },
        },
        ataItem: {
          include: {
            bidItem: {
              select: {
                description: true,
                unit: true,
              },
            },
          },
        },
      },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.ata.count({
        where: orgId
          ? {
              proposal: {
                bid: {
                  OR: [
                    { organizationId: orgId },
                    {
                      organizationId: null,
                      licitacoes: { importJob: { organizationId: orgId } },
                    },
                  ],
                },
              },
            }
          : undefined,
      }),
    ]);
    const atasWithResolvedCompany = atas.map((ata) => {
      const companyName = resolveCompanyNameByDate({
        bidCompanyName: ata.proposal?.bid?.company?.name,
        bidUpdatedAt: ata.proposal?.bid?.updatedAt,
        importCompanyName: ata.proposal?.bid?.licitacoes?.importJob?.company?.name,
        importUpdatedAt: ata.proposal?.bid?.licitacoes?.importJob?.updatedAt,
      });

      // Remapeia para o formato legado esperado pelo frontend
      const { ataItem, commitment, ...ataRest } = ata;

      return {
        ...ataRest,
        items: ataItem,
        commitments: commitment,
        source: "manual" as const,
        proposal: ata.proposal
          ? {
              ...ata.proposal,
              _count: { items: ata.proposal._count.proposalItem },
              bid: {
                ...ata.proposal.bid,
                company: {
                  name: companyName,
                },
              },
            }
          : ata.proposal,
      };
    });

    // Converte contratos do PNCP para o formato de ATA
    const atasPncp = contratosPncp.map((contrato) => {
      // Parse itensCompra (JSON) para extrair itens com valor e descrição
      let itensPncp: any[] = [];
      try {
        const raw = typeof contrato.itensCompra === "string"
          ? JSON.parse(contrato.itensCompra)
          : contrato.itensCompra;
        if (Array.isArray(raw)) {
          itensPncp = raw.map((item: any) => ({
            id: `${contrato.id}-${item.numeroItem ?? 0}`,
            quantidadeContratada: item.quantidade ?? 0,
            quantidadeEmpenhada: 0,
            valorUnitario: item.valorUnitarioEstimado ?? item.valorUnitario ?? 0,
            bidItem: {
              description: item.descricao ?? "",
              unit: item.unidadeMedida ?? "",
            },
          }));
        }
      } catch { itensPncp = []; }

      return {
        id: contrato.id,
        numero: contrato.numeroContratoEmpenho || contrato.numeroControlePNCP,
        status: "ATIVA",
        createdAt: contrato.dataPublicacao?.toISOString() || new Date().toISOString(),
        dataInicio: contrato.dataVigenciaInicio?.toISOString() || contrato.dataPublicacao?.toISOString() || new Date().toISOString(),
        dataFim: contrato.dataVigenciaFim?.toISOString() || new Date().toISOString(),
        dataRegistro: contrato.dataPublicacao?.toISOString() || null,
        secretaria: contrato.municipioOrgao || null,
        departamento: contrato.ufOrgao || null,
        observacao: contrato.objeto || null,
        source: "pncp" as const,
        tipoContrato: contrato.categoriaObjeto === "ATA" ? "ATA" : "CONTRATO",
        valorGlobal: contrato.valorGlobal || 0,
        totalItens: contrato.totalItensCompra || itensPncp.length || 0,
        urlContrato: contrato.urlContrato || null,
        numeroControlePNCP: contrato.numeroControlePNCP,
        proposal: {
          id: contrato.id,
          bid: {
            orgao: contrato.nomeOrgao || "Órgão",
            numeroProcesso: contrato.processo || null,
            numeroEdital: null,
            title: contrato.objeto?.substring(0, 100) || null,
            company: {
              name: contrato.nomeFornecedor || null,
            },
          },
        },
        commitments: [],
        items: itensPncp,
      };
    });

    // Combina ATAs manuais + ATAs do PNCP (sem duplicar as que já existem no banco)
    const atasPncpNaoDuplicadas = atasPncp.filter((pncpAta) => {
      // Se a ATA do PNCP já existe no banco (mesmo numeroControlePNCP), não duplica
      const numeroControle = pncpAta.numeroControlePNCP;
      if (!numeroControle) return true;
      return !atasWithResolvedCompany.some((dbAta: any) =>
        dbAta.pncpControle === numeroControle ||
        dbAta.pncpCompraKey === numeroControle
      );
    });

    const todasAtas = [...atasWithResolvedCompany, ...atasPncpNaoDuplicadas];

    return NextResponse.json({ atas: todasAtas, totalPncp: contratosPncp.length, resumoContratos });
  } catch (error) {
    console.error("Erro ao buscar ATAs:", error);
    return NextResponse.json({ error: "Erro ao buscar ATAs" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = bodySchema.parse(await req.json());
    const proposal = await prisma.proposal.findUnique({
      where: { id: body.proposalId },
      include: { 
        bid: { include: { bidItem: true } }, 
        proposalItem: true 
      },
    });
    
    if (!proposal) {
      return NextResponse.json({ error: "Proposta não encontrada" }, { status: 404 });
    }

    // Se itemIds foi fornecido, usar apenas esses items
    let itemsToCreate;
    if (body.itemIds && body.itemIds.length > 0) {
      // Filtrar ProposalItems selecionados
      const selectedProposalItems = proposal.proposalItem.filter((item) => 
        body.itemIds!.includes(item.id)
      );
      
      itemsToCreate = selectedProposalItems
        .filter((proposalItem) => proposalItem.bidItemId != null)
        .map((proposalItem) => {
          // Usar valorOrcado como valor unitário (valor de referência da licitação)
          const valorUnitario = proposalItem.valorOrcado || 
                               proposalItem.valorCotacao || 
                               proposalItem.valorUnitario || 
                               0;
          
          return {
            bidItemId: proposalItem.bidItemId as string,
            quantidadeContratada: proposalItem.quantidadeItem || 0,
            valorUnitario: valorUnitario,
          };
        });
    } else {
      // Se não há itemIds, usar todos os items do bid
      itemsToCreate = proposal.bid.bidItem.map((bidItem) => ({
        bidItemId: bidItem.id,
        quantidadeContratada: bidItem.quantity,
        valorUnitario: bidItem.referencePrice || 0,
      }));
    }

    const ata = await prisma.ata.create({
      data: {
        proposalId: proposal.id,
        dataInicio: new Date(body.dataInicio),
        dataFim: new Date(body.dataFim),
        diasAviso: body.diasAviso ?? [60, 30, 15, 7],
        ataItem: {
          create: itemsToCreate,
        },
      },
      include: { ataItem: true },
    });

    // Log de criação de ATA
    const [ataUser] = await requirePermission("canCreateAtas");
    if (ataUser?.id) {
      await createAuditLog({
        userId: ataUser.id,
        organizationId: ataUser.organizationId ?? undefined,
        action: "ATA_CREATED",
        entityType: "Ata",
        entityId: ata.id,
        description: `Novo ATA criado com ${ata.ataItem.length} itens`,
        newValues: { id: ata.id, dataInicio: ata.dataInicio, dataFim: ata.dataFim },
      });
    }

    // Captura silenciosa de preços — fire-and-forget (nunca bloqueia a resposta)
    const bidItemsMap = new Map<string, any>(proposal.bid.bidItem.map((bi: any) => [bi.id, bi]));
    captureFromAta({
      ataId: ata.id,
      organizationId: proposal.bid.organizationId,
      orgao: proposal.bid.orgao,
      ano: proposal.bid.ano,
      items: ata.ataItem
        .map((ataItem) => {
          const bidItem = bidItemsMap.get(ataItem.bidItemId);
          if (!bidItem) return null;
          return {
            valorUnitario: ataItem.valorUnitario,
            quantidadeContratada: ataItem.quantidadeContratada,
            descricao: bidItem.description,
            unidade: bidItem.unit ?? null,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null),
    }).catch(() => {});

    const { ataItem: createdItems, ...createdRest } = ata;
    return NextResponse.json({ ata: { ...createdRest, items: createdItems } });
  } catch (error) {
    console.error("ata create", error);
    return NextResponse.json({ error: "Falha ao criar ATA" }, { status: 500 });
  }
}

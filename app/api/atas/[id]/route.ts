import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { extractMarcaModelo } from "@/lib/pncp";

/** Converte "YYYY-MM-DD" em Date de meio-dia UTC para evitar virada de dia no timezone Brasil */
function parseDateOnly(s: string): Date {
  return new Date(`${s.slice(0, 10)}T12:00:00.000Z`);
}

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
    const [user, err] = await requirePermission("canViewAtas");
    if (err) return err;
    const { id } = await params;
    console.log("Buscando ATA com ID:", id);

    const ata = await prisma.ata.findUnique({
      where: { id },
      include: {
        proposal: {
          include: {
            bid: {
              include: {
                company: {
                  select: {
                    name: true,
                  },
                },
                licitacoes: {
                  include: {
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
                bidItemId: true,
                descricaoItem: true,
                valorOrcado: true,
                quantidadeItem: true,
                link: true,
              },
            },
          },
        },
        ataItem: {
          include: {
            bidItem: {
              select: {
                description: true,
                unit: true,
                quantity: true,
                referencePrice: true,
              },
            },
            commitmentItem: {
              include: {
                commitment: {
                  select: {
                    id: true,
                    numero: true,
                    data: true,
                  },
                },
              },
            },
          },
        },
        ataAlert: {
          select: {
            id: true,
            type: true,
            daysRemaining: true,
          },
        },
        commitment: {
          include: {
            commitmentItem: {
              include: {
                ataItem: {
                  select: {
                    bidItem: {
                      select: {
                        description: true,
                      },
                    },
                  },
                },
              },
            },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!ata) {
      // Fallback: pode ser um contrato do PNCP (cache)
      const contrato = await prisma.pncpContratoCache.findUnique({ where: { id } });
      if (!contrato) {
        console.log("ATA não encontrada para ID:", id);
        return NextResponse.json(
          { error: "ATA não encontrada" },
          { status: 404 }
        );
      }

      // Se o cache não tem itens, busca no PNCP on-the-fly
      let itensRaw: any[] = [];
      try {
        const cached = typeof contrato.itensCompra === "string"
          ? JSON.parse(contrato.itensCompra)
          : contrato.itensCompra;
        if (Array.isArray(cached) && cached.length > 0) {
          itensRaw = cached;
        }
      } catch { /* cache inválido */ }

      // Se não tem itens no cache, busca direto no PNCP
      if (itensRaw.length === 0 && contrato.numeroControlePncpCompra) {
        console.log("[atas/[id]] Buscando itens do PNCP on-the-fly para", contrato.numeroControlePncpCompra);
        try {
          const m = contrato.numeroControlePncpCompra.match(/^(\d{14})-(\d+)-(\d+)\/(\d{4})$/);
          if (m) {
            const base = `https://pncp.gov.br/api/pncp/v1/orgaos/${m[1]}/compras/${m[4]}/${parseInt(m[3], 10)}/itens`;
            for (let pagina = 1; pagina <= 5; pagina++) {
              const res = await fetch(`${base}?pagina=${pagina}&tamanhoPagina=50`, {
                headers: { Accept: "application/json" },
                signal: AbortSignal.timeout(15000),
              });
              if (!res.ok) break;
              const j = await res.json().catch(() => null);
              const pageItems = Array.isArray(j) ? j : (j?.itens ?? j?.data ?? []);
              if (pageItems.length === 0) break;
              itensRaw.push(...pageItems);
              if (pageItems.length < 50) break;
            }

            // Salva no cache para próximas consultas
            if (itensRaw.length > 0) {
              await prisma.pncpContratoCache.update({
                where: { id },
                data: {
                  itensCompra: JSON.stringify(itensRaw),
                  totalItensCompra: itensRaw.length,
                  itensFetchedAt: new Date(),
                },
              });
              console.log("[atas/[id]] Itens salvos no cache:", itensRaw.length);
            }
          }
        } catch (e) {
          console.log("[atas/[id]] Erro ao buscar itens do PNCP:", e instanceof Error ? e.message : String(e));
        }
      }

      // Mapeia itens para o formato esperado pelo frontend
      const itensPncp = itensRaw.map((item: any) => {
        const { marca, modelo } = extractMarcaModelo(item.descricao ?? "");
        return {
          id: `${contrato.id}-${item.numeroItem ?? 0}`,
          numeroItem: item.numeroItem ?? null,
          quantidadeContratada: item.quantidade ?? 0,
          quantidadeEmpenhada: 0,
          valorUnitario: item.valorUnitarioEstimado ?? item.valorUnitario ?? 0,
          marca: marca ?? null,
          modelo: modelo ?? null,
          bidItem: {
            description: item.descricao ?? "",
            unit: item.unidadeMedida ?? "",
            quantity: item.quantidade ?? 0,
            referencePrice: item.valorUnitarioEstimado ?? item.valorUnitario ?? 0,
          },
          commitmentItem: [],
        };
      });

      const valorTotal = contrato.valorGlobal ?? itensPncp.reduce((s, i) => s + i.quantidadeContratada * i.valorUnitario, 0);

      return NextResponse.json({
        ata: {
          id: contrato.id,
          numero: contrato.numeroContratoEmpenho || contrato.numeroControlePNCP,
          status: "ATIVA",
          createdAt: contrato.dataPublicacao?.toISOString() || new Date().toISOString(),
          dataInicio: contrato.dataVigenciaInicio?.toISOString() || contrato.dataPublicacao?.toISOString() || null,
          dataFim: contrato.dataVigenciaFim?.toISOString() || null,
          dataRegistro: contrato.dataPublicacao?.toISOString() || null,
          secretaria: contrato.municipioOrgao || null,
          departamento: contrato.ufOrgao || null,
          observacao: contrato.objeto || null,
          source: "pncp",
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
              company: { name: contrato.nomeFornecedor || null },
            },
            proposalItem: [],
          },
          ataItem: itensPncp,
          items: itensPncp,
          ataAlert: [],
          alerts: [],
          commitment: [],
          commitments: [],
          resumo: {
            valorTotalContratado: valorTotal,
            valorEmpenhado: 0,
            valorEmAberto: 0,
            qtdContratada: itensPncp.reduce((s, i) => s + i.quantidadeContratada, 0),
            qtdEmpenhada: 0,
          },
        }
      });
    }

    // Cross-tenant isolation
    if (user.organizationId && ata.proposal?.bid?.organizationId && ata.proposal.bid.organizationId !== user.organizationId) {
      return NextResponse.json({ error: "ATA não encontrada" }, { status: 404 });
    }

    // Calcular valores
    const valorTotalContratado = ata.ataItem.reduce(
      (sum, item) => sum + item.valorUnitario * item.quantidadeContratada,
      0
    );

    const valorEmpenhado = ata.ataItem.reduce(
      (sum, item) => sum + item.valorUnitario * item.quantidadeEmpenhada,
      0
    );

    const valorEmAberto = valorTotalContratado - valorEmpenhado;

    const qtdContratada = ata.ataItem.reduce((sum, item) => sum + item.quantidadeContratada, 0);
    const qtdEmpenhada = ata.ataItem.reduce((sum, item) => sum + item.quantidadeEmpenhada, 0);
    const qtdEntregue = ata.ataItem.reduce((sum, item) => sum + item.quantidadeEntregue, 0);
    const qtdEmAberto = qtdContratada - qtdEmpenhada;

    const normalize = (value?: string | null) =>
      (value || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, " ")
        .trim();

    const proposalLinkByBidItemId = new Map<string, string>();
    const proposalLinkByDescription = new Map<string, string>();

    for (const proposalItem of ata.proposal.proposalItem) {
      if (proposalItem.link) {
        if (proposalItem.bidItemId) {
          proposalLinkByBidItemId.set(proposalItem.bidItemId, proposalItem.link);
        }
        const descriptionKey = normalize(proposalItem.descricaoItem);
        if (descriptionKey) {
          proposalLinkByDescription.set(descriptionKey, proposalItem.link);
        }
      }
    }

    const ataItemsWithLink = ata.ataItem.map((item) => {
      const byBidItemId = proposalLinkByBidItemId.get(item.bidItemId);
      const byDescription = proposalLinkByDescription.get(normalize(item.bidItem?.description));
      return {
        ...item,
        link: byBidItemId || byDescription || null,
      };
    });

    const companyName = resolveCompanyNameByDate({
      bidCompanyName: ata.proposal?.bid?.company?.name,
      bidUpdatedAt: ata.proposal?.bid?.updatedAt,
      importCompanyName: ata.proposal?.bid?.licitacoes?.importJob?.company?.name,
      importUpdatedAt: ata.proposal?.bid?.licitacoes?.importJob?.updatedAt,
    });

    // Remapeia para o formato legado esperado pelo frontend
    const { ataItem: _ataItem, ataAlert, commitment: ataCommitments, ...ataRest } = ata;

    return NextResponse.json({
      ata: {
        ...ataRest,
        proposal: ata.proposal
          ? {
              ...ata.proposal,
              bid: {
                ...ata.proposal.bid,
                licitacao: ata.proposal.bid?.licitacoes ?? null,
                company: {
                  name: companyName,
                },
              },
            }
          : ata.proposal,
        items: ataItemsWithLink.map((item) => {
          const { commitmentItem, ...itemRest } = item;
          return { ...itemRest, commitmentItems: commitmentItem };
        }),
        alerts: ataAlert,
        commitments: ataCommitments.map((c) => {
          const { commitmentItem, ...cRest } = c;
          return { ...cRest, items: commitmentItem };
        }),
        resumo: {
          valorTotalContratado,
          valorEmpenhado,
          valorEmAberto,
          qtdContratada,
          qtdEmpenhada,
          qtdEntregue,
          qtdEmAberto,
        },
      },
    });
  } catch (error) {
    console.error("Erro ao buscar ATA:", error);
    return NextResponse.json(
      { error: "Erro ao buscar ATA" },
      { status: 500 }
    );
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [, permErr] = await requirePermission("canDeleteAtas");
    if (permErr) return permErr;
    const { id } = await params;

    if (!id) {
      return NextResponse.json(
        { error: "ID da ATA não encontrado" },
        { status: 400 }
      );
    }

    await prisma.ata.delete({
      where: { id },
    });

    return NextResponse.json({
      success: true,
      message: "ATA excluída com sucesso",
    });
  } catch (error) {
    console.error("Erro ao excluir ATA:", error);
    return NextResponse.json(
      { error: "Erro ao excluir ATA" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [, permErr] = await requirePermission("canEditAtas");
    if (permErr) return permErr;
    const { id } = await params;
    const { numeroProcesso, numeroAta, dataAta, secretaria, departamento, observacao, dataInicio, dataFim } = await req.json();

    if (!id) {
      return NextResponse.json(
        { error: "ID da ATA não encontrado" },
        { status: 400 }
      );
    }

    const ata = await prisma.ata.findUnique({
      where: { id },
      include: {
        proposal: {
          select: {
            bidId: true,
          },
        },
      },
    });

    if (!ata) {
      return NextResponse.json(
        { error: "ATA não encontrada" },
        { status: 404 }
      );
    }

    if (numeroAta || dataAta || secretaria !== undefined || departamento !== undefined || observacao !== undefined || dataInicio || dataFim) {
      const updatedAta = await prisma.ata.update({
        where: { id },
        data: {
          ...(numeroAta ? { numero: String(numeroAta).trim() } : {}),
          ...(dataAta ? { dataRegistro: parseDateOnly(dataAta) } : {}),
          ...(secretaria !== undefined ? { secretaria: secretaria?.trim() || null } : {}),
          ...(departamento !== undefined ? { departamento: departamento?.trim().slice(0, 50) || null } : {}),
          ...(observacao !== undefined ? { observacao: observacao?.trim().slice(0, 50) || null } : {}),
          ...(dataInicio ? { dataInicio: parseDateOnly(dataInicio) } : {}),
          ...(dataFim ? { dataFim: parseDateOnly(dataFim) } : {}),
        },
        include: {
          proposal: {
            include: {
              bid: {
                include: {
                  company: {
                    select: {
                      name: true,
                    },
                  },
                  licitacoes: {
                    include: {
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
          ataItem: {
            include: {
              bidItem: true,
            },
          },
        },
      });

      if (numeroProcesso) {
        await prisma.bid.update({
          where: { id: ata.proposal.bidId },
          data: {
            numeroProcesso: String(numeroProcesso).trim(),
          },
        });
      }

      const companyName = resolveCompanyNameByDate({
        bidCompanyName: updatedAta.proposal?.bid?.company?.name,
        bidUpdatedAt: updatedAta.proposal?.bid?.updatedAt,
        importCompanyName: updatedAta.proposal?.bid?.licitacoes?.importJob?.company?.name,
        importUpdatedAt: updatedAta.proposal?.bid?.licitacoes?.importJob?.updatedAt,
      });

      const { ataItem: updatedItems, ...updatedRest } = updatedAta;

      return NextResponse.json({
        success: true,
        ata: {
          ...updatedRest,
          items: updatedItems,
          proposal: updatedAta.proposal
            ? {
                ...updatedAta.proposal,
                bid: {
                  ...updatedAta.proposal.bid,
                  licitacao: updatedAta.proposal.bid?.licitacoes ?? null,
                  company: {
                    name: companyName,
                  },
                },
              }
            : updatedAta.proposal,
        },
        message: "Dados da ATA atualizados com sucesso",
      });
    }

    if (numeroProcesso) {
      await prisma.bid.update({
        where: { id: ata.proposal.bidId },
        data: {
          numeroProcesso: String(numeroProcesso).trim(),
        },
      });
    }

    return NextResponse.json({
      success: true,
      message: "Dados da ATA atualizados com sucesso",
    });
  } catch (error) {
    console.error("Erro ao atualizar dados da ATA:", error);
    return NextResponse.json(
      { error: "Erro ao atualizar dados da ATA" },
      { status: 500 }
    );
  }
}

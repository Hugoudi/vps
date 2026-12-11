import { prisma } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';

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

export async function GET(request: NextRequest) {
  try {
    const [user, err] = await requirePermission('canViewCommitments');
    if (err) return err;
    const orgId = user.organizationId ?? null;
    const commitments = await prisma.commitment.findMany({
      where: orgId
        ? {
            ata: {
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
            },
          }
        : undefined,
      select: {
        id: true,
        createdAt: true,
        numero: true,
        data: true,
        obs: true,
        transporte: true,
        dataColeta: true,
        dataEntrega: true,
        responsavelRecebimento: true,
        status: true,
        ata: {
          select: {
            id: true,
            numero: true,
            dataRegistro: true,
            dataInicio: true,
            dataFim: true,
            secretaria: true,
            departamento: true,
            status: true,
            proposal: {
              select: {
                id: true,
                bid: {
                  select: {
                    id: true,
                    updatedAt: true,
                    orgao: true,
                    numeroProcesso: true,
                    numeroEdital: true,
                    title: true,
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
          },
        },
        commitmentItem: {
          include: {
            ataItem: {
              select: {
                id: true,
                valorUnitario: true,
                bidItem: {
                  select: {
                    description: true,
                    unit: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
      take: 500,
    });

    // Calcular status para cada empenho
    const commitmentsList = commitments.map(commitment => {
      const isComplete = !!(
        commitment.transporte &&
        commitment.dataColeta &&
        commitment.dataEntrega &&
        commitment.responsavelRecebimento &&
        commitment.obs
      );

      const companyName = resolveCompanyNameByDate({
        bidCompanyName: commitment.ata?.proposal?.bid?.company?.name,
        bidUpdatedAt: commitment.ata?.proposal?.bid?.updatedAt,
        importCompanyName: commitment.ata?.proposal?.bid?.licitacoes?.importJob?.company?.name,
        importUpdatedAt: commitment.ata?.proposal?.bid?.licitacoes?.importJob?.updatedAt,
      });

      // Remapeia para o formato legado esperado pelo frontend
      const { commitmentItem, ...commitmentRest } = commitment;

      return {
        ...commitmentRest,
        items: commitmentItem,
        ata: {
          ...commitment.ata,
          proposal: commitment.ata?.proposal
            ? {
                ...commitment.ata.proposal,
                bid: {
                  ...commitment.ata.proposal.bid,
                  company: {
                    name: companyName,
                  },
                },
              }
            : commitment.ata.proposal,
        },
        status: isComplete ? 'concluido' : 'pendente'
      };
    });

    return NextResponse.json({ commitments: commitmentsList });
  } catch (error) {
    console.error('Erro ao buscar empenhos:', error);
    return NextResponse.json(
      { error: 'Erro ao buscar empenhos' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const [, permErr] = await requirePermission('canDeleteCommitments');
    if (permErr) return permErr;
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json(
        { error: 'ID do empenho não fornecido' },
        { status: 400 }
      );
    }

    // Buscar o commitment com seus itens para atualizar o saldo da ATA
    const commitment = await prisma.commitment.findUnique({
      where: { id },
      include: {
        commitmentItem: true,
        ata: true,
      },
    });

    if (!commitment) {
      return NextResponse.json(
        { error: 'Empenho não encontrado' },
        { status: 404 }
      );
    }

    // Excluir os itens do commitment e atualizar os AtaItems
    await prisma.$transaction(async (tx) => {
      // Para cada item do commitment, atualizar a quantidade empenhada no AtaItem
      for (const item of commitment.commitmentItem) {
        await tx.ataItem.update({
          where: { id: item.ataItemId },
          data: {
            quantidadeEmpenhada: {
              decrement: item.quantity,
            },
          },
        });
      }

      // Excluir os CommitmentItems
      await tx.commitmentItem.deleteMany({
        where: { commitmentId: id },
      });

      // Excluir o Commitment
      await tx.commitment.delete({
        where: { id },
      });
    });

    return NextResponse.json(
      { success: true, message: 'Empenho excluído com sucesso' },
      { status: 200 }
    );
  } catch (error) {
    console.error('Erro ao excluir empenho:', error);
    return NextResponse.json(
      { error: 'Erro ao excluir empenho' },
      { status: 500 }
    );
  }
}

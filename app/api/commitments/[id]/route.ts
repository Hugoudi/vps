export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { prisma } from '@/lib/db';
import { requirePermission } from '@/lib/auth';
import { upsertSetting } from '@/lib/settings';

const commitmentInclude = {
  ata: {
    select: {
      id: true,
      numero: true,
      secretaria: true,
      departamento: true,
      proposal: {
        select: {
          bid: {
            select: {
              id: true,
              orgao: true,
              numeroProcesso: true,
              numeroEdital: true,
              title: true,
              licitacoes: {
                select: {
                  importJob: {
                    select: {
                      company: {
                        select: {
                          name: true
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  },
  commitmentItem: {
    include: {
      ataItem: {
        select: {
          id: true,
          marca: true,
          modelo: true,
          valorUnitario: true,
          bidItem: {
            select: {
              description: true,
              unit: true
            }
          }
        }
      }
    }
  }
} as const;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [, err] = await requirePermission('canViewCommitments');
    if (err) return err;
    const { id } = await params;
    
    const commitment = await prisma.commitment.findUnique({
      where: { id },
      include: commitmentInclude
    });

    // Calcular status baseado no preenchimento dos campos de entrega
    if (commitment) {
      const isComplete = !!(
        commitment.transporte &&
        commitment.dataColeta &&
        commitment.dataEntrega &&
        commitment.responsavelRecebimento &&
        commitment.obs
      );
      
      commitment.status = isComplete ? 'completo' : 'pendente';
    }

    if (!commitment) {
      return NextResponse.json(
        { error: 'Empenho não encontrado' },
        { status: 404 }
      );
    }

    // Calcular valor total do empenho (remapeia para formato legado)
    const { commitmentItem: gotItems, ...gotRest } = commitment;
    const valorTotal = gotItems.reduce((sum, item) => sum + (item.valorTotal || 0), 0);

    return NextResponse.json({
      ...gotRest,
      items: gotItems,
      valorTotal
    });
  } catch (error) {
    console.error('Error fetching commitment:', error);
    return NextResponse.json(
      { error: 'Erro ao buscar empenho' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [user, permErr] = await requirePermission('canEditCommitments');
    if (permErr) return permErr;
    const { id } = await params;
    const body = await request.json();
    const orgId = user.organizationId ?? null;

    // ── Baixar empenho (pagar) ──────────────────────────────────────────────
    if (body.pagar === true) {
      const accountId = String(body.accountId || "").trim();
      if (!accountId) {
        return NextResponse.json({ error: "Selecione uma conta bancária." }, { status: 400 });
      }

      const commitment = await prisma.commitment.findUnique({
        where: { id },
        include: {
          commitmentItem: true,
          ata: {
            select: {
              proposal: {
                select: {
                  bid: {
                    select: {
                      organizationId: true,
                      licitacoes: { select: { importJob: { select: { organizationId: true } } } },
                    },
                  },
                },
              },
            },
          },
        },
      });

      if (!commitment) return NextResponse.json({ error: "Empenho não encontrado" }, { status: 404 });
      if (orgId) {
        const bidOrgId = commitment.ata?.proposal?.bid?.organizationId ?? null;
        const importOrgId = commitment.ata?.proposal?.bid?.licitacoes?.importJob?.organizationId ?? null;
        const allowed = bidOrgId === orgId || (bidOrgId === null && importOrgId === orgId);
        if (!allowed) return NextResponse.json({ error: "Empenho não encontrado" }, { status: 404 });
      }
      if (commitment.status === "pago") {
        return NextResponse.json({ error: "Empenho já foi baixado." }, { status: 400 });
      }

      const valorTotal = commitment.commitmentItem.reduce((sum, i) => sum + (i.valorTotal || 0), 0);

      const ACCOUNTS_KEY = "BANK_ACCOUNTS";
      const TRANSACTIONS_KEY = "BANK_TRANSACTIONS";

      const parseJSON = <T>(v: string | null | undefined, fb: T): T => {
        if (!v) return fb;
        try { return JSON.parse(v) as T; } catch { return fb; }
      };

      const [acctSetting, txnSetting] = await Promise.all([
        prisma.appSettings.findFirst({ where: { key: ACCOUNTS_KEY, organizationId: orgId } }),
        prisma.appSettings.findFirst({ where: { key: TRANSACTIONS_KEY, organizationId: orgId } }),
      ]);

      const accounts = parseJSON<any[]>(acctSetting?.value, []);
      const transactions = parseJSON<any[]>(txnSetting?.value, []);
      const accountIndex = accounts.findIndex((a: any) => a.id === accountId);

      if (accountIndex < 0) {
        return NextResponse.json({ error: "Conta bancária não encontrada." }, { status: 404 });
      }

      const account = accounts[accountIndex];
      const newBalance = Number(account.saldoAtual || 0) + valorTotal;

      accounts[accountIndex] = { ...account, saldoAtual: newBalance };
      transactions.push({
        id: randomUUID(),
        accountId,
        tipo: "entrada",
        valor: valorTotal,
        descricao: body.descricao || `Recebimento empenho ${commitment.numero || id}`,
        createdAt: new Date().toISOString(),
      });

      await Promise.all([
        upsertSetting(ACCOUNTS_KEY, JSON.stringify(accounts), orgId),
        upsertSetting(TRANSACTIONS_KEY, JSON.stringify(transactions), orgId),
        prisma.commitment.update({ where: { id }, data: { status: "pago" } }),
      ]);

      const updatedFull = await prisma.commitment.findUnique({ where: { id }, include: commitmentInclude });
      const paidItems = updatedFull?.commitmentItem || [];
      const vt = paidItems.reduce((sum, item) => sum + (item.valorTotal || 0), 0);
      return NextResponse.json({ ...updatedFull, items: paidItems, valorTotal: vt });
    }

    if (body.info) {
      const current = await prisma.commitment.findUnique({
        where: { id },
        select: {
          ataId: true,
          ata: {
            select: {
              proposal: {
                select: {
                  bid: {
                    select: {
                      id: true
                    }
                  }
                }
              }
            }
          }
        }
      });

      if (!current) {
        return NextResponse.json(
          { error: 'Empenho não encontrado' },
          { status: 404 }
        );
      }

      const commitmentUpdateData: {
        numero?: string | null;
        data?: Date | null;
      } = {};

      if (body.info.numero !== undefined) {
        commitmentUpdateData.numero = body.info.numero || null;
      }

      if (body.info.data !== undefined) {
        commitmentUpdateData.data = body.info.data ? new Date(body.info.data) : null;
      }

      const ataUpdateData: {
        secretaria?: string | null;
        departamento?: string | null;
      } = {};

      if (body.info.secretaria !== undefined) {
        ataUpdateData.secretaria = body.info.secretaria || null;
      }

      if (body.info.departamento !== undefined) {
        ataUpdateData.departamento = body.info.departamento || null;
      }

      const bidUpdateData: {
        orgao?: string | undefined;
      } = {};

      if (body.info.orgao !== undefined) {
        bidUpdateData.orgao = body.info.orgao || undefined;
      }

      await prisma.$transaction(async (tx) => {
        if (Object.keys(commitmentUpdateData).length > 0) {
          await tx.commitment.update({
            where: { id },
            data: commitmentUpdateData,
          });
        }

        if (Object.keys(ataUpdateData).length > 0) {
          await tx.ata.update({
            where: { id: current.ataId },
            data: ataUpdateData,
          });
        }

        if (Object.keys(bidUpdateData).length > 0 && current.ata?.proposal?.bid?.id) {
          await tx.bid.update({
            where: { id: current.ata.proposal.bid.id },
            data: bidUpdateData,
          });
        }
      });

      const updatedInfo = await prisma.commitment.findUnique({
        where: { id },
        include: commitmentInclude,
      });

      if (!updatedInfo) {
        return NextResponse.json(
          { error: 'Empenho não encontrado' },
          { status: 404 }
        );
      }

      const { commitmentItem: infoItems, ...infoRest } = updatedInfo;
      const valorTotal = infoItems.reduce((sum, item) => sum + (item.valorTotal || 0), 0);

      return NextResponse.json({
        ...infoRest,
        items: infoItems,
        valorTotal
      });
    }

    // Calcular novo status baseado no preenchimento dos campos
    const isComplete = !!(
      body.transporte &&
      body.dataColeta &&
      body.dataEntrega &&
      body.responsavelRecebimento &&
      body.obs
    );

    const updated = await prisma.commitment.update({
      where: { id },
      data: {
        transporte: body.transporte,
        dataColeta: body.dataColeta ? new Date(body.dataColeta) : null,
        dataEntrega: body.dataEntrega ? new Date(body.dataEntrega) : null,
        responsavelRecebimento: body.responsavelRecebimento,
        obs: body.obs,
        status: isComplete ? 'completo' : 'pendente'
      },
      include: commitmentInclude
    });

    // Calcular valor total do empenho (remapeia para formato legado)
    const { commitmentItem: updItems, ...updRest } = updated;
    const valorTotal = updItems.reduce((sum, item) => sum + (item.valorTotal || 0), 0);

    return NextResponse.json({
      ...updRest,
      items: updItems,
      valorTotal
    });
  } catch (error) {
    console.error('Error updating commitment:', error);
    return NextResponse.json(
      { error: 'Erro ao atualizar empenho' },
      { status: 500 }
    );
  }
}

export const dynamic = "force-dynamic";

import { prisma } from '@/lib/db';
import { requirePermission } from '@/lib/auth';
import { NextRequest, NextResponse } from 'next/server';

/** Converte "YYYY-MM-DD" em Date de meio-dia UTC para evitar virada de dia no timezone Brasil */
function parseDateOnly(s: string): Date {
  return new Date(`${s.slice(0, 10)}T12:00:00.000Z`);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [user, permErr] = await requirePermission('canCreateCommitments');
    if (permErr) return permErr;

    const resolvedParams = await params;
    const ataId = resolvedParams.id;
    const { items, numeroEmpenho, dataEmpenho } = await request.json();

    if (!items || items.length === 0) {
      return NextResponse.json(
        { error: 'Nenhum item selecionado' },
        { status: 400 }
      );
    }

    if (!numeroEmpenho || !numeroEmpenho.trim()) {
      return NextResponse.json(
        { error: 'Número do empenho é obrigatório' },
        { status: 400 }
      );
    }

    // Verificar se o número já existe
    const existingCommitment = await prisma.commitment.findFirst({
      where: { numero: numeroEmpenho.trim() },
    });

    if (existingCommitment) {
      return NextResponse.json(
        { error: 'Este número de empenho já existe' },
        { status: 400 }
      );
    }

    // Verificar se a ATA existe e está ativa
    const orgId = user.organizationId ?? undefined;
    const ata = await prisma.ata.findFirst({
      where: user.isSuperAdmin
        ? { id: ataId }
        : {
            id: ataId,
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
      include: { ataItem: true },
    });

    if (!ata) {
      return NextResponse.json({ error: 'ATA não encontrada' }, { status: 404 });
    }

    if (ata.status !== 'ATIVA') {
      return NextResponse.json(
        { error: 'ATA não está ativa' },
        { status: 400 }
      );
    }

    // Gerar número único para o empenho
    const lastCommitment = await prisma.commitment.findFirst({
      orderBy: { createdAt: 'desc' },
      select: { numero: true },
    });

    let nextNumber = 1;
    if (lastCommitment?.numero) {
      const lastNum = parseInt(lastCommitment.numero.replace(/\D/g, ''), 10);
      nextNumber = lastNum + 1;
    }

    const commitmentNumber = `EMP-${String(nextNumber).padStart(6, '0')}`;

    // Criar o empenho com os itens selecionados
    const commitment = await prisma.commitment.create({
      data: {
        numero: numeroEmpenho.trim(),
        ataId,
        data: dataEmpenho ? parseDateOnly(dataEmpenho) : new Date(),
        commitmentItem: {
          create: items.map((item: { itemId: string; quantity: number }) => {
            const ataItem = ata.ataItem.find((ai) => ai.id === item.itemId);
            if (!ataItem) throw new Error(`Item ${item.itemId} não encontrado`);

            const saldoDisponivel =
              ataItem.quantidadeContratada - ataItem.quantidadeEmpenhada;

            if (item.quantity > saldoDisponivel) {
              throw new Error(
                `Quantidade solicitada (${item.quantity}) excede o saldo disponível (${saldoDisponivel})`
              );
            }

            return {
              ataItemId: item.itemId,
              quantity: item.quantity,
              valorUnitario: ataItem.valorUnitario,
              valorTotal: item.quantity * ataItem.valorUnitario,
            };
          }),
        },
      },
      include: {
        commitmentItem: {
          include: {
            ataItem: {
              include: {
                bidItem: true,
              },
            },
          },
        },
      },
    });

    // Atualizar quantidadeEmpenhada dos itens
    await Promise.all(
      items.map((item: { itemId: string; quantity: number }) => {
        return prisma.ataItem.update({
          where: { id: item.itemId },
          data: {
            quantidadeEmpenhada: {
              increment: item.quantity,
            },
          },
        });
      })
    );

    return NextResponse.json({ commitment });
  } catch (error) {
    console.error('Erro ao gerar empenho:', error);
    return NextResponse.json(
      { error: 'Erro ao gerar empenho' },
      { status: 500 }
    );
  }
}

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [user, permErr] = await requirePermission("canViewAtas");
    if (permErr) return permErr;
    const { id } = await params;
    const orgId = user.organizationId ?? null;

    const commitment = await prisma.commitment.findUnique({
      where: { id },
      include: {
        commitmentItem: {
          include: {
            ataItem: {
              include: {
                bidItem: { select: { description: true, unit: true } },
              },
            },
            commitmentDelivery: true,
          },
        },
        ata: {
          include: {
            proposal: {
              select: {
                bid: {
                  select: {
                    organizationId: true,
                    licitacoes: {
                      select: {
                        importJob: { select: { organizationId: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!commitment) {
      return NextResponse.json({ error: "Empenho não encontrado" }, { status: 404 });
    }

    // Cross-tenant isolation
    if (orgId) {
      const bidOrgId = commitment.ata.proposal?.bid?.organizationId ?? null;
      const importOrgId =
        commitment.ata.proposal?.bid?.licitacoes?.importJob?.organizationId ?? null;
      const allowed =
        bidOrgId === orgId || (bidOrgId === null && importOrgId === orgId);
      if (!allowed) {
        return NextResponse.json({ error: "Empenho não encontrado" }, { status: 404 });
      }
    }

    // Remapeia para o formato legado esperado pelo frontend
    const { commitmentItem, ...commitmentRest } = commitment;
    return NextResponse.json({
      commitment: {
        ...commitmentRest,
        items: commitmentItem.map((item) => {
          const { commitmentDelivery, ...itemRest } = item;
          return { ...itemRest, deliveries: commitmentDelivery };
        }),
      },
    });
  } catch (error) {
    console.error("empenho get", error);
    return NextResponse.json({ error: "Erro ao buscar empenho" }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [user, permErr] = await requirePermission("canEditAtas");
    if (permErr) return permErr;
    const { id } = await params;
    const orgId = user.organizationId ?? null;

    const commitment = await prisma.commitment.findUnique({
      where: { id },
      include: {
        ata: {
          include: {
            proposal: {
              select: {
                bid: {
                  select: {
                    organizationId: true,
                    licitacoes: {
                      select: {
                        importJob: { select: { organizationId: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!commitment) {
      return NextResponse.json({ error: "Empenho não encontrado" }, { status: 404 });
    }

    if (orgId) {
      const bidOrgId = commitment.ata.proposal?.bid?.organizationId ?? null;
      const importOrgId =
        commitment.ata.proposal?.bid?.licitacoes?.importJob?.organizationId ?? null;
      const allowed =
        bidOrgId === orgId || (bidOrgId === null && importOrgId === orgId);
      if (!allowed) {
        return NextResponse.json({ error: "Empenho não encontrado" }, { status: 404 });
      }
    }

    const { numero, data, obs, status, dataColeta, dataEntrega, responsavelRecebimento, transporte } =
      await req.json();

    const updated = await prisma.commitment.update({
      where: { id },
      data: {
        ...(numero !== undefined ? { numero: String(numero).trim() || null } : {}),
        ...(data !== undefined ? { data: data ? new Date(data) : null } : {}),
        ...(obs !== undefined ? { obs: obs?.trim() || null } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(dataColeta !== undefined ? { dataColeta: dataColeta ? new Date(dataColeta) : null } : {}),
        ...(dataEntrega !== undefined ? { dataEntrega: dataEntrega ? new Date(dataEntrega) : null } : {}),
        ...(responsavelRecebimento !== undefined
          ? { responsavelRecebimento: responsavelRecebimento?.trim() || null }
          : {}),
        ...(transporte !== undefined ? { transporte: transporte?.trim() || null } : {}),
      },
    });

    if (user?.id) {
      await createAuditLog({
        userId: user.id,
        organizationId: user.organizationId ?? undefined,
        action: "COMMITMENT_UPDATED",
        entityType: "Commitment",
        entityId: id,
        description: `Empenho atualizado: ${numero || commitment.numero || id}`,
        newValues: { status, numero, data },
      });
    }

    return NextResponse.json({ commitment: updated });
  } catch (error) {
    console.error("empenho patch", error);
    return NextResponse.json({ error: "Erro ao atualizar empenho" }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [user, permErr] = await requirePermission("canDeleteAtas");
    if (permErr) return permErr;
    const { id } = await params;
    const orgId = user.organizationId ?? null;

    const commitment = await prisma.commitment.findUnique({
      where: { id },
      include: {
        commitmentItem: true,
        ata: {
          include: {
            proposal: {
              select: {
                bid: {
                  select: {
                    organizationId: true,
                    licitacoes: {
                      select: {
                        importJob: { select: { organizationId: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!commitment) {
      return NextResponse.json({ error: "Empenho não encontrado" }, { status: 404 });
    }

    if (orgId) {
      const bidOrgId = commitment.ata.proposal?.bid?.organizationId ?? null;
      const importOrgId =
        commitment.ata.proposal?.bid?.licitacoes?.importJob?.organizationId ?? null;
      const allowed =
        bidOrgId === orgId || (bidOrgId === null && importOrgId === orgId);
      if (!allowed) {
        return NextResponse.json({ error: "Empenho não encontrado" }, { status: 404 });
      }
    }

    // Reverter saldos empenhados antes de deletar
    for (const item of commitment.commitmentItem) {
      await prisma.ataItem.update({
        where: { id: item.ataItemId },
        data: { quantidadeEmpenhada: { decrement: item.quantity } },
      });
    }

    await prisma.commitment.delete({ where: { id } });

    if (user?.id) {
      await createAuditLog({
        userId: user.id,
        organizationId: user.organizationId ?? undefined,
        action: "COMMITMENT_DELETED",
        entityType: "Commitment",
        entityId: id,
        description: `Empenho excluído: ${commitment.numero || id}`,
        oldValues: { id, numero: commitment.numero },
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("empenho delete", error);
    return NextResponse.json({ error: "Erro ao excluir empenho" }, { status: 500 });
  }
}

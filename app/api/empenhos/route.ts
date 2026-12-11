import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { canEmpenhar } from "@/lib/ata";
import { requirePermission } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";

export const runtime = "nodejs";

const bodySchema = z.object({
  ataId: z.string(),
  numero: z.string().optional(),
  data: z.string().optional(),
  obs: z.string().optional(),
  items: z.array(z.object({ ataItemId: z.string(), quantity: z.number().positive() })).min(1),
});

export async function POST(req: Request) {
  try {
    const [user, permErr] = await requirePermission('canCreateCommitments');
    if (permErr) return permErr;
    const orgId = user.organizationId ?? null;
    const body = bodySchema.parse(await req.json());
    const ataRaw = await prisma.ata.findUnique({
      where: { id: body.ataId },
      include: {
        ataItem: true,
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
    });
    if (!ataRaw) return NextResponse.json({ error: "ATA não encontrada" }, { status: 404 });
    if (orgId) {
      const bidOrgId = ataRaw.proposal?.bid?.organizationId ?? null;
      const importOrgId = ataRaw.proposal?.bid?.licitacoes?.importJob?.organizationId ?? null;
      const allowed = bidOrgId === orgId || (bidOrgId === null && importOrgId === orgId);
      if (!allowed) return NextResponse.json({ error: "ATA não encontrada" }, { status: 404 });
    }
    const ata = ataRaw;

    // Validate saldos
    for (const item of body.items) {
      const ataItem = ata.ataItem.find((ai) => ai.id === item.ataItemId);
      if (!ataItem) return NextResponse.json({ error: "Item inválido" }, { status: 400 });
      const check = canEmpenhar({ contratada: ataItem.quantidadeContratada, empenhada: ataItem.quantidadeEmpenhada, novaQuantidade: item.quantity });
      if (!check.ok) return NextResponse.json({ error: check.reason }, { status: 400 });
    }

    const commitment = await prisma.commitment.create({
      data: {
        ataId: body.ataId,
        numero: body.numero,
        data: body.data ? new Date(body.data) : undefined,
        obs: body.obs,
        commitmentItem: {
          create: body.items.map((i) => {
            const ataItem = ata.ataItem.find((ai) => ai.id === i.ataItemId);
            return {
              ataItemId: i.ataItemId,
              quantity: i.quantity,
              valorUnitario: ataItem?.valorUnitario || 0,
              valorTotal: i.quantity * (ataItem?.valorUnitario || 0),
            };
          }),
        },
      },
    });

    // Update saldos
    for (const item of body.items) {
      await prisma.ataItem.update({
        where: { id: item.ataItemId },
        data: { quantidadeEmpenhada: { increment: item.quantity } },
      });
    }

    // Log de criação de empenho
    if (user?.id) {
      await createAuditLog({
        userId: user.id,
        organizationId: user?.organizationId ?? undefined,
        action: "COMMITMENT_CREATED",
        entityType: "Commitment",
        entityId: commitment.id,
        description: `Novo empenho criado: ${body.numero || "N/A"} com ${body.items.length} itens`,
        newValues: { id: commitment.id, numero: commitment.numero, data: commitment.data },
      });
    }

    return NextResponse.json({ commitmentId: commitment.id });
  } catch (error) {
    console.error("empenho", error);
    return NextResponse.json({ error: "Falha ao criar empenho" }, { status: 500 });
  }
}

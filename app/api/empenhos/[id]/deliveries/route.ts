import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { canEntregar } from "@/lib/ata";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  deliveries: z.array(
    z.object({
      commitmentItemId: z.string(),
      quantity: z.number().positive(),
      data: z.string().optional(),
      invoiceNumber: z.string().optional(),
    })
  ),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, permErr] = await requirePermission("canCreateCommitments");
    if (permErr) return permErr;
    const orgId = user.organizationId ?? null;
    const { id } = await params;
    const body = bodySchema.parse(await req.json());
    const commitment = await prisma.commitment.findUnique({
      where: { id },
      include: {
        commitmentItem: { include: { commitmentDelivery: true } },
        ata: { select: { proposal: { select: { bid: { select: { organizationId: true } } } } } },
      },
    });
    if (!commitment) return NextResponse.json({ error: "Empenho não encontrado" }, { status: 404 });
    if (orgId && commitment.ata?.proposal?.bid?.organizationId !== orgId) {
      return NextResponse.json({ error: "Empenho não encontrado" }, { status: 404 });
    }

    for (const delivery of body.deliveries) {
      const item = commitment.commitmentItem.find((ci) => ci.id === delivery.commitmentItemId);
      if (!item) return NextResponse.json({ error: "Item inválido" }, { status: 400 });
      const alreadyDelivered = item.commitmentDelivery.reduce((sum, d) => sum + d.quantity, 0);
      const check = canEntregar({ empenhada: item.quantity, entregue: alreadyDelivered, novaQuantidade: delivery.quantity });
      if (!check.ok) return NextResponse.json({ error: check.reason }, { status: 400 });
    }

    for (const delivery of body.deliveries) {
      await prisma.commitmentDelivery.create({
        data: {
          commitmentItemId: delivery.commitmentItemId,
          quantity: delivery.quantity,
          data: delivery.data ? new Date(delivery.data) : new Date(),
          invoiceNumber: delivery.invoiceNumber,
        },
      });
      // increment delivered
      await prisma.commitmentItem.update({ where: { id: delivery.commitmentItemId }, data: {} });
    }

    const ataItems = await prisma.ataItem.findMany({
      where: { ataId: commitment.ataId },
      include: { commitmentItem: { include: { commitmentDelivery: true } } },
    });
    for (const ataItem of ataItems) {
      const delivered = ataItem.commitmentItem.reduce(
        (sum, ci) => sum + ci.commitmentDelivery.reduce((inner, d) => inner + d.quantity, 0),
        0
      );
      await prisma.ataItem.update({ where: { id: ataItem.id }, data: { quantidadeEntregue: delivered } });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("deliveries", error);
    return NextResponse.json({ error: "Falha ao registrar entrega" }, { status: 500 });
  }
}

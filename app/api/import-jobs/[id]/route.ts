import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { id: string } | Promise<{ id: string }> }) {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;
    const resolved = await Promise.resolve(params as any);
    const id = resolved?.id;
    if (!id) return NextResponse.json({ error: "Parâmetro id ausente" }, { status: 400 });
    const job = await prisma.importJob.findFirst({
      where: user.isSuperAdmin
        ? { id }
        : { id, organizationId: user.organizationId ?? null },
      include: {
        company: {
          select: { id: true, name: true },
        },
      },
    });
    if (!job) return NextResponse.json({ error: "Importação não encontrada" }, { status: 404 });
    return NextResponse.json({ job });
  } catch (error) {
    console.error("get import job error", error);
    return NextResponse.json({ error: "Falha ao buscar" }, { status: 500 });
  }
}

export async function PATCH(req: Request, { params }: { params: { id: string } | Promise<{ id: string }> }) {
  try {
    const [user, err] = await requirePermission("canEditBids");
    if (err) return err;
    const resolved = await Promise.resolve(params as any);
    const id = resolved?.id;
    if (!id) return NextResponse.json({ error: "Parâmetro id ausente" }, { status: 400 });

    const body = await req.json();
    const { companyId } = body as { companyId?: string | null };

    const existing = await prisma.importJob.findFirst({
      where: user.isSuperAdmin
        ? { id }
        : { id, organizationId: user.organizationId ?? null },
      select: { id: true },
    });

    if (!existing) return NextResponse.json({ error: "Importação não encontrada" }, { status: 404 });

    const job = await prisma.importJob.update({
      where: { id: existing.id },
      data: { companyId: companyId || null },
      include: {
        company: { select: { id: true, name: true } },
        Licitacoes: { select: { id: true } },
      },
    });

    if (job.Licitacoes?.id) {
      await prisma.bid.updateMany({
        where: { licitacaoId: job.Licitacoes.id },
        data: { companyId: job.companyId || null },
      });
    }

    return NextResponse.json({ job });
  } catch (error) {
    console.error("patch import job error", error);
    return NextResponse.json({ error: "Falha ao atualizar" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, { params }: { params: { id: string } | Promise<{ id: string }> }) {
  try {
    const [user, permErr] = await requirePermission("canDeleteBids");
    if (permErr) return permErr;

    const resolved = await Promise.resolve(params as any);
    const id = resolved?.id;
    if (!id) return NextResponse.json({ error: "Parâmetro id ausente" }, { status: 400 });
    
    // Buscar o job para pegar o bidId
    const job = await prisma.importJob.findFirst({
      where: user.isSuperAdmin
        ? { id }
        : { id, organizationId: user.organizationId ?? null },
      include: { Licitacoes: true }
    });
    
    if (!job) {
      return NextResponse.json({ error: "Importação não encontrada" }, { status: 404 });
    }

    // Deletar arquivos associados
    await prisma.fileAsset.deleteMany({
      where: { importJobId: id }
    });

    // Deletar licitação e dependências se existir
    const licId = job.licitacaoId;
    if (licId) {
      // Buscar o bid vinculado
      const bid = await prisma.bid.findUnique({
        where: { licitacaoId: licId },
        select: { id: true, proposal: { select: { id: true } } },
      });

      if (bid) {
        // 1. Deletar ProposalItems (dependem de Proposal e BidItem)
        for (const proposal of bid.proposal) {
          await prisma.proposalItem.deleteMany({ where: { proposalId: proposal.id } });
        }
        // 2. Deletar Proposals
        await prisma.proposal.deleteMany({ where: { bidId: bid.id } });
        // BidItems e Bid são eliminados em cascata quando Licitacoes for deletado
      }
    }

    // Deletar FileAssets antes do ImportJob (relação sem onDelete: Cascade)
    await prisma.fileAsset.deleteMany({ where: { importJobId: id } });

    // Deletar o job de importação
    await prisma.importJob.delete({
      where: { id }
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("delete import job error", error);
    return NextResponse.json({ error: "Falha ao deletar" }, { status: 500 });
  }
}

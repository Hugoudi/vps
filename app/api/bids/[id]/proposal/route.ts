import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  status: z.enum(["EM_PREPARACAO", "ENVIADA", "VENCIDA", "NAO_VENCIDA"]).optional(),
  orgaoCnpj: z.string().optional(),
  orgaoUrl: z.string().optional(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const [user, permErr] = await requirePermission("canCreateProposals");
    if (permErr) return permErr;

    const { id } = await params;
    const bid = await prisma.bid.findFirst({
      where: user.isSuperAdmin
        ? { licitacaoId: id }
        : {
            licitacaoId: id,
            OR: [
              { organizationId: user.organizationId ?? null },
              { organizationId: null, licitacoes: { importJob: { organizationId: user.organizationId ?? null } } },
            ],
          },
      select: { id: true, orgao: true, licitacaoId: true },
    });

    if (!bid) return NextResponse.json({ error: "Licitação não encontrada" }, { status: 404 });
    const body = bodySchema.parse(await req.json());

    // Encontra ou cria uma proposta existente para o bidId
    let proposal = await prisma.proposal.findFirst({ where: { bidId: bid.id } });
    const oldStatus = proposal?.status;
    
    if (proposal) {
      // Atualiza proposta existente
      proposal = await prisma.proposal.update({
        where: { id: proposal.id },
        data: { status: body.status },
      });
    } else {
      // Cria nova proposta
      proposal = await prisma.proposal.create({
        data: { bidId: bid.id, status: body.status ?? "EM_PREPARACAO" },
      });
    }

    // Trigger: Se status mudou para NAO_VENCIDA (ganhou), inicia monitoramento
    // TODO: BidMonitor model needs bidId/orgaoCnpj/orgaoNome fields to support this
    // if (body.status === "NAO_VENCIDA" && oldStatus !== "NAO_VENCIDA" && user.organizationId) {
    //   try {
    //     const existingMonitor = await prisma.bidMonitor.findFirst({
    //       where: {
    //         organizationId: user.organizationId,
    //         bidId: bid.id,
    //       },
    //     });
    //     if (!existingMonitor) {
    //       await prisma.bidMonitor.create({
    //         data: {
    //           bidId: bid.id,
    //           orgaoCnpj: bid.licitacaoId,
    //           orgaoNome: bid.orgao,
    //           organizationId: user.organizationId,
    //         },
    //       });
    //     }
    //   } catch (error) {
    //     console.error("Erro ao iniciar monitoramento:", error);
    //   }
    // }

    return NextResponse.json({ proposalId: proposal.id });
  } catch (error) {
    console.error("proposal error", error);
    return NextResponse.json({ error: "Falha ao salvar proposta" }, { status: 500 });
  }
}

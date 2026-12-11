import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const licitacao = await prisma.licitacoes.findUnique({
      where: { id },
      include: {
        importJob: true,
        bid: {
          include: {
            bidItem: true,
            proposal: true,
          }
        }
      }
    });

    if (!licitacao) {
      return NextResponse.json({
        exists: false,
        message: "Licitação não encontrada no banco",
        id
      });
    }

    return NextResponse.json({
      exists: true,
      id: licitacao.id,
      orgao: licitacao.orgao,
      numeroEdital: licitacao.numeroEdital,
      numeroProcesso: licitacao.numeroProcesso,
      ano: licitacao.ano,
      createdAt: licitacao.createdAt,
      importJobId: licitacao.importJobId,
      importJobOrgId: licitacao.importJob?.organizationId ?? null,
      bidId: licitacao.bid?.id ?? null,
      bidOrgId: licitacao.bid?.organizationId ?? null,
      bidItemCount: licitacao.bid?.bidItem?.length ?? 0,
      proposalCount: licitacao.bid?.proposal?.length ?? 0,
      itensExtraidosCount: Array.isArray(licitacao.itensExtraidos)
        ? licitacao.itensExtraidos.length
        : 0,
      hasDadosEstruturados: !!licitacao.dadosEstruturados,
      hasCabecalho: !!licitacao.cabecalho,
      hasResumoCompleto: !!licitacao.resumoCompleto,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

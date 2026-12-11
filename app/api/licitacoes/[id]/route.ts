import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
	request: Request,
	{ params }: { params: Promise<{ id: string }> }
) {
	try {
		const [user, permErr] = await requirePermission("canViewBids");
		if (permErr) return permErr;

		const { id } = await params;

		const licitacao = await prisma.licitacoes.findFirst({
			where: user.isSuperAdmin
				? { id }
				: {
					id,
					OR: [
						{ bid: { organizationId: user.organizationId ?? null } },
						{ importJob: { organizationId: user.organizationId ?? null } },
					],
				},
			include: {
				importJob: {
					include: {
						fileAsset: true,
					},
				},
				bid: {
					include: {
						bidItem: true,
					},
				},
			},
		});

		if (!licitacao) {
			return NextResponse.json({ error: "Licitação não encontrada" }, { status: 404 });
		}

		return NextResponse.json({ licitacao });
	} catch (error) {
		console.error("Erro ao buscar licitação:", error);
		return NextResponse.json({ error: "Falha ao buscar licitação" }, { status: 500 });
	}
}

export async function DELETE(
	request: Request,
	{ params }: { params: Promise<{ id: string }> }
) {
	try {
		const [user, permErr] = await requirePermission("canDeleteBids");
		if (permErr) return permErr;

		const { id } = await params;
		const licitacao = await prisma.licitacoes.findFirst({
			where: user.isSuperAdmin
				? { id }
				: {
					id,
					OR: [
						{ bid: { organizationId: user.organizationId ?? null } },
						{ importJob: { organizationId: user.organizationId ?? null } },
					],
				},
			select: { id: true },
		});

		if (!licitacao) {
			return NextResponse.json({ error: "Licitação não encontrada" }, { status: 404 });
		}

		// Buscar Bid vinculado para deletar dependentes manualmente
		const bid = await prisma.bid.findUnique({
			where: { licitacaoId: licitacao.id },
			select: { id: true },
		});

		if (bid) {
			// Deletar ProposalItems → Proposals → BidItems antes do Bid
			const proposals = await prisma.proposal.findMany({
				where: { bidId: bid.id },
				select: { id: true },
			});
			const proposalIds = proposals.map((p) => p.id);
			if (proposalIds.length > 0) {
				await prisma.proposalItem.deleteMany({ where: { proposalId: { in: proposalIds } } });
				await prisma.proposal.deleteMany({ where: { id: { in: proposalIds } } });
			}
			await prisma.bidItem.deleteMany({ where: { bidId: bid.id } });
			await prisma.bid.delete({ where: { id: bid.id } });
		}

		// Desvincular ImportJob (licitacaoId é opcional, setar null)
		await prisma.importJob.updateMany({
			where: { licitacaoId: licitacao.id },
			data: { licitacaoId: null },
		});

		// Deletar a licitação
		await prisma.licitacoes.delete({
			where: { id: licitacao.id },
		});

		return NextResponse.json({ success: true });
	} catch (error: any) {
		console.error("Erro ao deletar licitação:", error);
		const message = error?.message?.includes("foreign key")
			? "Não é possível deletar: existem registros vinculados."
			: "Falha ao deletar licitação";
		return NextResponse.json({ error: message }, { status: 500 });
	}
}

export async function PATCH(
	request: Request,
	{ params }: { params: Promise<{ id: string }> }
) {
	try {
		const [user, permErr] = await requirePermission("canEditBids");
		if (permErr) return permErr;

		const { id } = await params;
		const body = await request.json();

		const existing = await prisma.licitacoes.findFirst({
			where: user.isSuperAdmin
				? { id }
				: {
					id,
					OR: [
						{ bid: { organizationId: user.organizationId ?? null } },
						{ importJob: { organizationId: user.organizationId ?? null } },
					],
				},
			select: { id: true },
		});

		if (!existing) {
			return NextResponse.json({ error: "Licitação não encontrada" }, { status: 404 });
		}

		const licitacao = await prisma.licitacoes.update({
			where: { id: existing.id },
			data: body,
			include: {
				importJob: true,
			},
		});

		return NextResponse.json({ licitacao });
	} catch (error) {
		console.error("Erro ao atualizar licitação:", error);
		return NextResponse.json({ error: "Falha ao atualizar licitação" }, { status: 500 });
	}
}

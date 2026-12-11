import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET() {
	try {
		const [user, err] = await requirePermission("canViewBids");
		if (err) return err;
		const orgId = user.organizationId ?? null;
		const licitacoes = await prisma.licitacoes.findMany({
			orderBy: { createdAt: "desc" },
			where: orgId ? { importJob: { organizationId: orgId } } : undefined,
			include: {
				importJob: {
					select: {
						status: true,
						log: true,
					},
				},
			},
		});

		return NextResponse.json({ licitacoes });
	} catch (error) {
		console.error("Erro ao buscar licitações:", error);
		return NextResponse.json({ error: "Falha ao buscar licitações" }, { status: 500 });
	}
}

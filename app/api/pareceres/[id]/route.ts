import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getParecer } from "@/lib/parecer";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/pareceres/[importJobId]
 * Recupera um parecer específico do banco
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;

    const { id } = await params;

    if (!id) {
      return NextResponse.json(
        { error: "ID do ImportJob é obrigatório" },
        { status: 400 }
      );
    }

    if (!user.isSuperAdmin) {
      const job = await prisma.importJob.findFirst({
        where: { id, organizationId: user.organizationId ?? null },
        select: { id: true },
      });
      if (!job) {
        return NextResponse.json(
          { error: "Parecer não encontrado" },
          { status: 404 }
        );
      }
    }

    const parecer = await getParecer(id);

    if (!parecer) {
      return NextResponse.json(
        { error: "Parecer não encontrado" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      parecer
    });
  } catch (error) {
    console.error("Erro ao buscar parecer:", error);
    return NextResponse.json(
      { error: "Erro ao buscar parecer" },
      { status: 500 }
    );
  }
}

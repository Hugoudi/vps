import { NextResponse } from "next/server";
import { listarPareceres } from "@/lib/parecer";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

/**
 * GET /api/pareceres
 * Lista todos os pareceres com paginação
 */
export async function GET(req: Request) {
  try {
    const [, err] = await requirePermission("canViewBids");
    if (err) return err;

    const url = new URL(req.url);
    const limit = parseInt(url.searchParams.get("limit") || "10");
    const offset = parseInt(url.searchParams.get("offset") || "0");
    const orderBy = (url.searchParams.get("orderBy") || "recente") as
      | "recente"
      | "antigo";

    const resultado = await listarPareceres({
      limit,
      offset,
      orderBy
    });

    return NextResponse.json({
      success: true,
      ...resultado
    });
  } catch (error) {
    console.error("Erro ao listar pareceres:", error);
    return NextResponse.json(
      { error: "Erro ao listar pareceres" },
      { status: 500 }
    );
  }
}

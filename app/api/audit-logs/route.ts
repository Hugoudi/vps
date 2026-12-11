import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getAuditLogs } from "@/lib/audit";

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();

    if (!user || user.role !== "ADMIN") {
      return NextResponse.json(
        { error: "Acesso negado" },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const userId = searchParams.get("userId");
    const entityType = searchParams.get("entityType");
    const action = searchParams.get("action");
    const limit = Math.min(200, parseInt(searchParams.get("limit") || "100"));
    const skip = parseInt(searchParams.get("skip") || "0");

    const logs = await getAuditLogs({
      userId: userId || undefined,
      entityType: entityType || undefined,
      action: action || undefined,
      limit,
      skip,
    });

    return NextResponse.json({ logs });
  } catch (error) {
    console.error("Erro ao buscar logs:", error);
    return NextResponse.json(
      { error: "Erro ao buscar logs" },
      { status: 500 }
    );
  }
}

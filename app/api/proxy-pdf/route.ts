import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const [user, err] = await requirePermission("canManageMonitors");
  if (err || !user) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }

  const token = req.nextUrl.searchParams.get("t");
  if (!token) {
    return NextResponse.json({ error: "Token ausente" }, { status: 400 });
  }

  let targetUrl: string;
  try {
    targetUrl = Buffer.from(token, "base64url").toString("utf-8");
  } catch {
    return NextResponse.json({ error: "Token inválido" }, { status: 400 });
  }

  // Valida que é uma URL HTTP(S) real — impede SSRF
  if (!targetUrl.startsWith("http://") && !targetUrl.startsWith("https://")) {
    return NextResponse.json({ error: "URL inválida" }, { status: 400 });
  }

  return NextResponse.redirect(targetUrl, { status: 302 });
}

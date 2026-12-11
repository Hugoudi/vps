import { NextResponse } from "next/server";
import mammoth from "mammoth";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const [, authErr] = await requirePermission("canAccessConfig");
  if (authErr) return authErr;

  try {
    const form = await request.formData();
    const file = form.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "Arquivo obrigatório" }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const filename = file.name.toLowerCase();
    const isDocx = filename.endsWith(".docx") || file.type.includes("word");
    const isTxt = filename.endsWith(".txt") || file.type.includes("text/plain");

    let html = "";

    if (isDocx) {
      const result = await (mammoth as any).convertToHtml({ buffer });
      html = result.value || "";
    } else if (isTxt) {
      html = `<pre>${buffer.toString("utf8")}</pre>`;
    } else {
      html = `<pre>${buffer.toString("utf8")}</pre>`;
    }

    return NextResponse.json({ html, filename: file.name });
  } catch (error) {
    console.error("Erro ao converter arquivo:", error);
    return NextResponse.json({ error: "Falha ao converter arquivo" }, { status: 500 });
  }
}
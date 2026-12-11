/**
 * GET /api/pncp-download?url=...&filename=...
 *
 * Proxy que baixa um arquivo do PNCP no servidor e entrega ao browser.
 * Necessário porque o PNCP não envia headers CORS, bloqueando fetch() do browser.
 */
import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  const url = req.nextUrl.searchParams.get("url");
  if (!url) {
    return NextResponse.json({ error: "url é obrigatório" }, { status: 400 });
  }

  // Segurança: só permitir downloads do PNCP
  if (!url.includes("pncp.gov.br")) {
    return NextResponse.json({ error: "Apenas URLs do PNCP são permitidas" }, { status: 400 });
  }

  const filename = req.nextUrl.searchParams.get("filename") || "anexo";

  console.log(`[pncp-download] Baixando: ${url} (filename: ${filename})`);

  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept": "application/octet-stream,*/*",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(20000),
    });

    console.log(`[pncp-download] Status: ${res.status}, Content-Type: ${res.headers.get("content-type")}`);

    if (!res.ok) {
      console.warn(`[pncp-download] PNCP retornou ${res.status}`);
      return NextResponse.json(
        { error: `PNCP retornou ${res.status}` },
        { status: 502 }
      );
    }

    const contentType = res.headers.get("content-type") || "application/octet-stream";
    const arrayBuffer = await res.arrayBuffer();
    const sizeMB = (arrayBuffer.byteLength / 1024 / 1024).toFixed(2);
    console.log(`[pncp-download] Baixado: ${sizeMB}MB (${contentType})`);

    // Retorna o arquivo binário para o browser
    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${encodeURIComponent(filename)}"`,
        "Cache-Control": "no-cache",
      },
    });
  } catch (e: any) {
    const msg = e?.message ?? String(e);
    console.error(`[pncp-download] Erro: ${msg}`);
    return NextResponse.json(
      { error: `Erro ao baixar: ${msg.slice(0, 200)}` },
      { status: 502 }
    );
  }
}

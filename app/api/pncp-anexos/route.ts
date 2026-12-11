/**
 * GET /api/pncp-anexos?pncpUrl=...
 *
 * Busca os anexos (editais, documentos) de uma contratação no PNCP.
 * Retorna a lista de URLs para download dos arquivos.
 *
 * Endpoint correto: GET /pncp-api/v1/orgaos/{cnpj}/compras/{ano}/{seq}/arquivos
 */
import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PNCP_API = "https://pncp.gov.br/pncp-api/v1";

function parsePncpUrl(url: string): { cnpj: string; ano: number; seq: string } | null {
  // Formato: https://pncp.gov.br/app/editais/{cnpj}/{ano}/{seq}
  const m = url.match(/\/editais\/(\d{14})\/(\d{4})\/(\d+)/i);
  if (m) return { cnpj: m[1], ano: parseInt(m[2]), seq: m[3] };

  // Formato: https://pncp.gov.br/app/contratacoes/{numeroControlePNCP}
  const m2 = url.match(/\/contratacoes\/(\d{14})-(\d{4})-(\d+)/i);
  if (m2) return { cnpj: m2[1], ano: parseInt(m2[2]), seq: m2[3] };

  return null;
}

export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewBids");
  if (err) return err;

  const pncpUrl = req.nextUrl.searchParams.get("pncpUrl");
  if (!pncpUrl) {
    return NextResponse.json({ error: "pncpUrl é obrigatório" }, { status: 400 });
  }

  const parsed = parsePncpUrl(pncpUrl);
  if (!parsed) {
    return NextResponse.json({ error: "URL do PNCP inválida" }, { status: 400 });
  }

  const { cnpj, ano, seq } = parsed;
  console.log(`[pncp-anexos] Buscando: cnpj=${cnpj} ano=${ano} seq=${seq}`);

  try {
    // Endpoint correto: lista de arquivos da contratação
    const arquivosUrl = `${PNCP_API}/orgaos/${cnpj}/compras/${ano}/${seq}/arquivos`;
    console.log(`[pncp-anexos] GET ${arquivosUrl}`);

    const res = await fetch(arquivosUrl, {
      headers: { Accept: "application/json", "User-Agent": "LiciteAgora/1.0" },
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) {
      console.warn(`[pncp-anexos] API retornou ${res.status}`);
      return NextResponse.json({
        ok: true,
        arquivos: [],
        message: `PNCP retornou ${res.status}. Faça upload manual.`,
      });
    }

    const lista = await res.json().catch(() => []);
    console.log(`[pncp-anexos] Encontrados ${Array.isArray(lista) ? lista.length : 0} arquivos`);

    if (!Array.isArray(lista) || lista.length === 0) {
      return NextResponse.json({
        ok: true,
        arquivos: [],
        message: "Nenhum anexo encontrado.",
      });
    }

    // Converte para formato padronizado
    const arquivos: Array<{ url: string; titulo: string; tipodocumentocodigo?: number }> = [];

    for (const item of lista) {
      // A API retorna "uri" ou "url" com a URL completa de download
      let downloadUrl = item.uri || item.url || `${PNCP_API}/orgaos/${cnpj}/compras/${ano}/${seq}/arquivos/${item.sequencialDocumento || item.id}`;
      // Remover qualquer porta não-padrão — o PNCP retorna portas dinâmicas (3160, 59562, etc)
      // que são bloqueadas em muitos ambientes (Vercel, firewalls). HTTPS 443 funciona.
      downloadUrl = downloadUrl.replace(/:\d+(?=\/)/, "");
      const titulo = item.titulo || item.nomeArquivo || `Documento ${item.sequencialDocumento || item.id || "?"}`;

      arquivos.push({
        url: downloadUrl,
        titulo,
        tipodocumentocodigo: item.tipoDocumentoId || item.tipoDocumentoCodigo,
      });

      console.log(`[pncp-anexos] Arquivo: ${titulo} → ${downloadUrl}`);
    }

    return NextResponse.json({ ok: true, arquivos });
  } catch (e: any) {
    const msg = e?.message ?? String(e);
    console.error(`[pncp-anexos] Erro: ${msg}`);
    return NextResponse.json({
      ok: true,
      arquivos: [],
      message: `Erro: ${msg.slice(0, 200)}. Faça upload manual.`,
    });
  }
}

/**
 * POST /api/portal-reprocessar-itens
 *
 * Reprocessa um PortalAlerta existente para extrair itens/lotes
 * chamando a API interna do portal (BLL, Licitanet etc.) via fetch.
 * Não usa Playwright nem scraper-worker.
 *
 * Body: { id: string }  // ID do PortalAlerta
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";

export const runtime = "nodejs";

type LoteItem = { descricao: string; quantidade?: number; valorUnitario?: number };

// ─── Extratores por plataforma ───────────────────────────────────────────────

/** Extrai texto bruto de um bloco de HTML (remove tags) */
function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/&#\d+;/g, (m) => {
    try { return String.fromCharCode(parseInt(m.slice(2, -1))); } catch { return " "; }
  }).replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").trim();
}

/** Extrai células <td> de uma linha <tr> */
function parseTds(tr: string): string[] {
  return [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(([, v]) => stripTags(v));
}

async function extractBllLotes(detailUrl: string): Promise<LoteItem[]> {
  const baseUrl = new URL(detailUrl).origin;

  // 1. Buscar a página de detalhes para obter o batchProcessId do onclick
  const pageRes = await fetch(detailUrl, {
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!pageRes.ok) return [];
  const pageHtml = await pageRes.text();

  // Extrair batchProcessId do onclick="GetBatchesInfo('...')"
  const batchMatch = pageHtml.match(/GetBatchesInfo\s*\(\s*'([^']+)'\s*\)/);
  if (!batchMatch) return [];
  const batchProcessId = batchMatch[1];

  // 2. Chamar /Process/ProcessBatches (sem token — validação não é enforçada)
  const batchUrl = `${baseUrl}/Process/ProcessBatches?param1=${encodeURIComponent(batchProcessId)}&token=`;
  const batchRes = await fetch(batchUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json;charset=utf-8",
      "X-Requested-With": "XMLHttpRequest",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      "Referer": detailUrl,
    },
    body: "",
    signal: AbortSignal.timeout(15_000),
  });
  if (!batchRes.ok) return [];
  const batchJson = await batchRes.json() as { modal?: string; html?: string };
  if (batchJson.modal === "error" || !batchJson.html) return [];

  const lotesHtml = batchJson.html;

  // 3. Parsear a tabela com header "Especificação"
  // Encontrar a tabela de itens (tem th "Especifica")
  const tableMatch = lotesHtml.match(/<table[^>]*>(?:(?!<\/table>)[\s\S])*?Especifica[\s\S]*?<\/table>/i);
  if (!tableMatch) return [];
  const tableHtml = tableMatch[0];

  // Extrair linhas <tr>
  const rows = [...tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  const itens: LoteItem[] = [];

  for (const [, rowInner] of rows) {
    // Ignorar linhas de cabeçalho (contêm <th>)
    if (/<th/i.test(rowInner)) continue;
    const tds = parseTds(rowInner);
    if (tds.length < 3) continue;

    // Colunas: 0=N°, 1=Especificação, 2=Unidade, 3=Quant., 4=Val. Ref.
    const descricao = tds[1] ?? tds[0] ?? "";
    if (!descricao || descricao.length < 3) continue;

    const qtdRaw = tds[3] ?? "";
    const valRaw = tds[4] ?? "";

    const quantidade = parseFloat(qtdRaw.replace(/\./g, "").replace(",", ".")) || undefined;
    const valorUnitario = parseFloat(valRaw.replace(/\./g, "").replace(",", ".")) || undefined;

    itens.push({ descricao: descricao.slice(0, 500), quantidade, valorUnitario });
  }

  return itens;
}

async function extractLicitanetLotes(baseUrl: string, processoId: string): Promise<LoteItem[]> {
  try {
    const res = await fetch(`${baseUrl}/api/licitacao/${processoId}/itens`, {
      headers: { "Accept": "application/json", "X-Requested-With": "XMLHttpRequest" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return [];
    const json = await res.json();
    const rows: unknown[] = json?.data ?? json?.itens ?? (Array.isArray(json) ? json : []);
    return rows.map((r: any) => ({
      descricao: String(r.descricao ?? r.Descricao ?? r.objeto ?? ""),
      quantidade: parseFloat(r.quantidade ?? "0") || undefined,
      valorUnitario: parseFloat(r.valorUnitario ?? r.valorEstimado ?? "0") || undefined,
    })).filter((i) => i.descricao.length > 0);
  } catch {
    return [];
  }
}

// ─── Rota principal ───────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids");
  if (err) return err;
  if (!user.organizationId) {
    return NextResponse.json({ error: "Usuário sem organização" }, { status: 400 });
  }

  const body = await req.json().catch(() => ({})) as { id?: string };
  const { id } = body;
  if (!id) {
    return NextResponse.json({ error: "id é obrigatório" }, { status: 400 });
  }

  const alerta = await prisma.portalAlerta.findFirst({
    where: { id, organizationId: user.organizationId },
    include: { portalScraperConfig: { select: { baseUrl: true, plataforma: true } } },
  });
  if (!alerta) {
    return NextResponse.json({ error: "Alerta não encontrado" }, { status: 404 });
  }

  const plataforma = alerta.portalScraperConfig?.plataforma?.toUpperCase() ?? "";

  // Extrair só o domínio base (https://bllcompras.com)
  const rawBaseUrl = alerta.portalScraperConfig?.baseUrl ?? alerta.urlPortal ?? "";
  let baseUrl = "";
  try { baseUrl = new URL(rawBaseUrl).origin; } catch { baseUrl = rawBaseUrl.replace(/\/$/, ""); }

  // processoId = param1 da urlPortal (hash interno do BLL) ou portalExternalId
  const detailUrl = alerta.urlPortal ?? alerta.urlEdital ?? "";
  let processoId = "";
  try {
    const u = new URL(detailUrl);
    processoId = u.searchParams.get("param1") ?? "";
  } catch { /* ignore */ }
  if (!processoId) processoId = alerta.portalExternalId ?? "";

  if (plataforma === "BLL" && !detailUrl) {
    return NextResponse.json({ error: "Alerta sem urlPortal para extração BLL" }, { status: 400 });
  }
  if (plataforma !== "BLL" && (!processoId || !baseUrl)) {
    return NextResponse.json({ error: "Não foi possível identificar o processo" }, { status: 400 });
  }

  let itens: LoteItem[] = [];

  if (plataforma === "BLL") {
    itens = await extractBllLotes(detailUrl);
  } else if (plataforma === "LICITANET") {
    itens = await extractLicitanetLotes(baseUrl, processoId);
  } else {
    return NextResponse.json(
      { error: `Plataforma ${plataforma} não suporta extração via API ainda` },
      { status: 422 }
    );
  }

  // Salvar no banco mesmo se vazio (para evitar re-tentativas futuras)
  await prisma.portalAlerta.update({
    where: { id },
    data: { itens: itens.length > 0 ? itens : undefined },
  });

  return NextResponse.json({ ok: true, id, itensExtraidos: itens.length, itens });
}

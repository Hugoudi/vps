/**
 * POST /api/internal/wa-analyze
 *
 * Ponte interna para o serviço WhatsApp (scripts/wa-evo-service.mjs).
 * Disparada quando o usuário digita *ler* num edital do PNCP que ainda
 * não foi analisado. Baixa TODOS os anexos da contratação, extrai o
 * texto de cada um e roda o pipeline oficial de análise (summary →
 * import-jobs → confirm) com a sessão de um usuário da organização —
 * assim cota de IA, prompt config e persistência ficam idênticos ao site.
 *
 * Auth: CRON_SECRET (Bearer / x-cron-secret / ?secret=) — mesmo dos crons.
 *
 * Body: { "notificationId": "<PncpNotification.id>" }
 * Retorna: { ok, importJobId?, totalItens?, arquivosLidos?, code?, ... }
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { checkCronAuth } from "@/lib/cron-auth";
import { generateSessionToken } from "@/lib/auth";
import { checkAiLimit } from "@/lib/ai-limit";
import { extractFromBufferWithPages } from "@/lib/text-extraction";
import * as XLSX from "xlsx";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

const PNCP_API = "https://pncp.gov.br/pncp-api/v1";
const APP_BASE =
  (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "https://www.liciteagora.com.br").replace(/\/+$/, "");

const MAX_FILES = 8;
const MAX_FILE_BYTES = 40 * 1024 * 1024;
const PER_FILE_CHARS = 120_000;
const TOTAL_CHARS = 400_000;

function parsePncpUrl(url: string): { cnpj: string; ano: number; seq: string } | null {
  const m = url.match(/\/editais\/(\d{14})\/(\d{4})\/(\d+)/i);
  if (m) return { cnpj: m[1], ano: parseInt(m[2], 10), seq: m[3] };
  const m2 = url.match(/\/contratacoes\/(\d{14})-(\d{4})-(\d+)/i);
  if (m2) return { cnpj: m2[1], ano: parseInt(m2[2], 10), seq: m2[3] };
  return null;
}

type Anexo = { url: string; titulo: string };

async function listarAnexos(pncpUrl: string): Promise<Anexo[]> {
  const parsed = parsePncpUrl(pncpUrl);
  if (!parsed) return [];
  const base = `${PNCP_API}/orgaos/${parsed.cnpj}/compras/${parsed.ano}/${parsed.seq}`;
  try {
    const res = await fetch(`${base}/arquivos`, {
      headers: { Accept: "application/json", "User-Agent": "LiciteAgora/1.0" },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return [];
    const lista = await res.json().catch(() => []);
    const arr = Array.isArray(lista) ? lista : lista?.resultado || [];
    return arr
      .map((a: any) => {
        const raw = a.uri || a.url || `${base}/arquivos/${a.sequencialDocumento || a.id}`;
        return {
          url: String(raw).replace(/:\d+(?=\/)/, ""),
          titulo: String(a.titulo || a.nomeArquivo || `documento-${a.sequencialDocumento || a.id || "?"}`),
        };
      })
      .filter((a: Anexo) => a.url);
  } catch {
    return [];
  }
}

async function baixarBuffer(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" },
      redirect: "follow",
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) return null;
    const len = Number(res.headers.get("content-length") || 0);
    if (len > MAX_FILE_BYTES) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > MAX_FILE_BYTES ? null : buf;
  } catch {
    return null;
  }
}

function looksBinary(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, 8000);
  let weird = 0;
  for (const b of sample) if (b < 9 || (b > 13 && b < 32)) weird++;
  return weird / Math.max(1, sample.length) > 0.05;
}

async function extrairTexto(buffer: Buffer, nome: string): Promise<{ text: string; motivo?: string }> {
  const lower = nome.toLowerCase();
  try {
    if (/\.(xlsx|xls)$/.test(lower)) {
      const wb = XLSX.read(buffer, { type: "buffer" });
      const parts: string[] = [];
      for (const sheetName of wb.SheetNames.slice(0, 12)) {
        const csv = XLSX.utils.sheet_to_csv(wb.Sheets[sheetName]);
        if (csv.trim()) parts.push(`--- aba: ${sheetName} ---\n${csv}`);
      }
      return { text: parts.join("\n\n") };
    }
    if (/\.(doc|zip|rar|7z|dwg|ofx)$/.test(lower)) {
      return { text: "", motivo: "formato sem extração de texto" };
    }
    const { text } = await extractFromBufferWithPages({ buffer, filename: nome });
    if (!text || text.trim().length < 20) {
      // fallback: pode ser texto puro/CSV renomeado
      if (!looksBinary(buffer)) {
        const raw = buffer.toString("utf8");
        if (raw.trim().length >= 100) return { text: raw };
      }
      return { text: text || "", motivo: text && text.trim().length >= 20 ? undefined : "sem texto extraível (possível digitalizado)" };
    }
    return { text };
  } catch (e: any) {
    return { text: "", motivo: `falha na extração: ${String(e?.message || e).slice(0, 120)}` };
  }
}

async function readSsePayload(res: Response): Promise<any> {
  const reader = res.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let buf = "";
  let last: any = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const chunks = buf.split("\n\n");
    buf = chunks.pop() || "";
    for (const chunk of chunks) {
      const line = chunk.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      const payload = line.slice(6).trim();
      if (!payload || payload === "[DONE]") continue;
      try { last = JSON.parse(payload); } catch { /* ignora */ }
    }
  }
  return last;
}

export async function POST(req: Request) {
  const authErr = checkCronAuth(req);
  if (authErr) {
    // Dev local sem CRON_SECRET: libera só fora de produção (o service local
    // não tem o secret configurado). Em produção o checkCronAuth é obrigatório.
    const devOpen = process.env.NODE_ENV !== "production" && !process.env.CRON_SECRET;
    if (!devOpen) return authErr;
    console.warn("[wa-analyze] CRON_SECRET ausente — auth relaxada (dev only)");
  }

  let body: any;
  try { body = await req.json(); } catch {
    return NextResponse.json({ ok: false, code: "bad_body" }, { status: 400 });
  }
  const notificationId = String(body?.notificationId || "").trim();
  if (!notificationId) {
    return NextResponse.json({ ok: false, code: "bad_body" }, { status: 400 });
  }

  const notif = await prisma.pncpNotification.findUnique({
    where: { id: notificationId },
    select: {
      id: true, organizationId: true, pncpUrl: true, orgaoNome: true,
      objeto: true, importJobId: true,
    },
  });
  if (!notif) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });

  // Idempotente: já analisado?
  if (notif.importJobId) {
    const lic = await prisma.licitacoes.findUnique({
      where: { importJobId: notif.importJobId },
      select: { id: true, resumoExecutivo: true, parecerCompleto: true },
    });
    if (lic?.resumoExecutivo || lic?.parecerCompleto) {
      return NextResponse.json({ ok: true, code: "already_done", importJobId: notif.importJobId });
    }
  }

  const org = await prisma.organization.findUnique({
    where: { id: notif.organizationId },
    select: { id: true, status: true, plan: true },
  });
  if (!org) return NextResponse.json({ ok: false, code: "org_not_found" }, { status: 404 });
  if (org.status === "SUSPENDED" || org.status === "CANCELLED") {
    return NextResponse.json({ ok: false, code: "org_blocked", motivo: org.status }, { status: 403 });
  }

  // Cota de IA antes de gastar download/extração
  const aiLimit = await checkAiLimit(org.id);
  if (!aiLimit.allowed) {
    return NextResponse.json({ ok: false, code: "ai_limit", used: aiLimit.used, limit: aiLimit.limit });
  }

  // Usuário da org para a sessão interna (ADMIN passa no RBAC; canCreateBids pros demais)
  const user = await prisma.user.findFirst({
    where: {
      organizationId: org.id,
      isActive: true,
      OR: [{ role: "ADMIN" }, { canCreateBids: true }, { isSuperAdmin: true }],
    },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (!user) {
    return NextResponse.json({ ok: false, code: "no_user" }, { status: 403 });
  }

  const anexos = await listarAnexos(notif.pncpUrl);
  if (!anexos.length) {
    return NextResponse.json({ ok: false, code: "no_files" });
  }

  // Baixa e extrai cada anexo, preservando a fronteira entre arquivos
  const partes: string[] = [];
  const lidos: string[] = [];
  const falhas: { nome: string; motivo: string }[] = [];
  let totalChars = 0;

  for (const anexo of anexos.slice(0, MAX_FILES)) {
    const nome = anexo.titulo.replace(/[^\w\s.()_-]/g, "").slice(0, 120) || "documento";
    const buffer = await baixarBuffer(anexo.url);
    if (!buffer) {
      falhas.push({ nome, motivo: "download falhou" });
      continue;
    }
    const { text, motivo } = await extrairTexto(buffer, nome);
    const limpo = (text || "").trim();
    if (limpo.length < 100) {
      falhas.push({ nome, motivo: motivo || "texto insuficiente" });
      continue;
    }
    const fatia = limpo.slice(0, PER_FILE_CHARS);
    if (totalChars + fatia.length > TOTAL_CHARS) {
      falhas.push({ nome, motivo: "corte por tamanho máximo da análise" });
      continue;
    }
    totalChars += fatia.length;
    partes.push(`=== ${nome} ===\n\n${fatia}`);
    lidos.push(nome);
    if (totalChars >= TOTAL_CHARS) break;
  }

  if (partes.length === 0) {
    return NextResponse.json({ ok: false, code: "no_text", falhas });
  }

  const textoCombinado = partes.join("\n\n");
  const arquivosDesc = lidos.length > 1 ? `${lidos.length} arquivos` : lidos[0];

  // Sessão interna curta — assina como o usuário da org pro pipeline oficial
  const token = generateSessionToken();
  await prisma.session.create({
    data: {
      token,
      userId: user.id,
      organizationId: org.id,
      expiresAt: new Date(Date.now() + 15 * 60e3),
    },
  });
  const cookie = `sessionToken=${token}`;

  try {
    // 1) Análise (SSE) — mesmo endpoint do site, em modo texto
    const sumRes = await fetch(`${APP_BASE}/api/import-jobs/summary`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ text: textoCombinado, filename: "edital-analise.txt" }),
      signal: AbortSignal.timeout(290_000),
    });

    if (!sumRes.ok || !sumRes.body) {
      let motivo = `summary_http_${sumRes.status}`;
      try {
        const j = await sumRes.json();
        if (j?.error) motivo = String(j.error).slice(0, 200);
      } catch { /* ignore */ }
      return NextResponse.json({ ok: false, code: "analysis_failed", motivo });
    }

    const payload = await readSsePayload(sumRes);
    if (!payload) {
      return NextResponse.json({ ok: false, code: "analysis_failed", motivo: "stream vazio" });
    }
    if (payload.ai_limit_reached) {
      return NextResponse.json({ ok: false, code: "ai_limit", used: payload.used, limit: payload.limit });
    }
    if (payload.error || !payload.done) {
      return NextResponse.json({
        ok: false,
        code: "analysis_failed",
        motivo: String(payload.error || "análise incompleta").slice(0, 250),
      });
    }

    // 2) Cria o ImportJob + Licitação (mesmo POST do site)
    const extractedData = payload.extractedData || {};
    const cab = extractedData.cabecalho || {};
    const anoNum = cab.ano ? parseInt(String(cab.ano), 10) : NaN;
    const impRes = await fetch(`${APP_BASE}/api/import-jobs`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        orgao: cab.orgao || notif.orgaoNome || undefined,
        numeroEdital: cab.numeroEdital || undefined,
        numeroProcesso: cab.numeroProcesso || undefined,
        ano: Number.isFinite(anoNum) ? anoNum : undefined,
        summary: payload.summary || undefined,
        extractedData,
        pncpUrl: notif.pncpUrl,
      }),
      signal: AbortSignal.timeout(60000),
    });
    const impJson = await impRes.json().catch(() => ({}));
    const jobId = impJson?.job?.id;
    if (!impRes.ok || !jobId) {
      return NextResponse.json({
        ok: false,
        code: "persist_failed",
        motivo: String(impJson?.error || `http_${impRes.status}`).slice(0, 200),
      });
    }

    // 3) Confirma — persiste Bid/BidItems/Proposal/ProposalItems + parecer
    const confRes = await fetch(`${APP_BASE}/api/import-jobs/${jobId}/confirm`, {
      method: "POST",
      headers: { cookie },
      signal: AbortSignal.timeout(120000),
    });
    if (!confRes.ok) {
      const cj = await confRes.json().catch(() => ({}));
      return NextResponse.json({
        ok: false,
        code: "confirm_failed",
        importJobId: jobId,
        motivo: String(cj?.error || `http_${confRes.status}`).slice(0, 200),
      });
    }

    // 4) Liga a notificação ao job — *pdf*/*planilha*/*ler* passam a funcionar
    await prisma.pncpNotification.update({
      where: { id: notif.id },
      data: { importJobId: jobId, isImported: true },
    });

    return NextResponse.json({
      ok: true,
      importJobId: jobId,
      totalItens: payload.totalItens ?? payload.itens?.length ?? 0,
      arquivosLidos: lidos,
      arquivosComFalha: falhas,
      descricao: arquivosDesc,
    });
  } catch (e: any) {
    const msg = String(e?.message || e);
    const code = /timeout|aborted/i.test(msg) ? "timeout" : "internal_error";
    return NextResponse.json({ ok: false, code, motivo: msg.slice(0, 200) });
  } finally {
    await prisma.session.delete({ where: { token } }).catch(() => {});
  }
}

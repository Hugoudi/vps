#!/usr/bin/env node
/**
 * Serviço WhatsApp via Evolution API (Docker local) — substitui o wa-sender.
 *
 *   node scripts/wa-evo-service.mjs
 *
 * 1. Drena WhatsJourneyMessage sentAt=null via REST (jitter humano 30-90s)
 * 2. HTTP :8787 recebe webhooks da Evolution:
 *      MESSAGES_UPSERT   → resposta do cliente: repliedAt/attendant + ntfy + IA
 *      MESSAGES_UPDATE   → delivered/read (log)
 *      CONNECTION_UPDATE → se cair, avisa no ntfy pra re-parear
 * 3. Console da plataforma (consoleReply): intents com dados reais —
 *    certidões, empenhos, atas, editais do radar, resumo da última análise
 *    e conta — cada resposta leva magic link pro lugar certo do site.
 * 4. IA atendente (gpt-4o-mini): fallback do console; responde no contexto
 *    da jornada + edital âncora; opt-out fecha; "quero falar com alguém" → humano.
 *
 * Zero exposição externa: a Evolution (container) chama
 * host.docker.internal:8787 — nada sai do PC.
 */
import fs from "node:fs";
import http from "node:http";
import { get as httpsGet } from "node:https";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { createSalesAgent } from "./wa-sales-agent.mjs";

// env: .env.vercel-prod primeiro, .env como fallback; wa-evolution/.env tem EVO_API_KEY
for (const f of [".env.vercel-prod", ".env", "wa-evolution/.env"]) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, "utf8").split("\n")) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)="?(.*?)"?\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

const EVO = (process.env.EVO_API_URL || "http://localhost:8080").replace(/\/$/, "");
const KEY = process.env.EVO_API_KEY || "";
const INST = process.env.EVO_INSTANCE || "liciteagora";
const PORT = Number(process.env.WA_SVC_PORT || 8787);
const NTFY = process.env.WHATSAPP_NTFY_TOPIC || "";
const OPENAI = process.env.OPENAI_API_KEY || process.env.OPENAI_KEY || "";
const BLOCKLIST = new Set(["5534991981085"]);
const STOP_WORDS = /^(parar|descadastr|stop|unsubscribe|chega|cancelar)$/i;
const HUMAN_WORDS = /\b(pessoa|falar com (algu[ée]m|o dono|hugo)|suporte|ajuda humana)\b/i;
const POLL_MS = 60_000;
const MAX_AI_POR_DIA = 4;

const prisma = new PrismaClient();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = () => 30_000 + Math.random() * 60_000;

// enriquece a notificação com dados abertos do PNCP (detalhe da
// contratação) quando a busca não trouxe prazo/valor. Atualiza o
// banco e devolve o objeto já fundido.
async function enrichNotif(n) {
  const m = n?.pncpId?.match(/^(\d{14})-(\d{4})-(\d+)$/);
  if (!m || (n.dataEncerramentoProposta && n.valorEstimado != null)) return n;
  try {
    // node fetch trava em IPv6 nessa VPS — https nativo força IPv4
    const d = await new Promise((resolve) => {
      const req = httpsGet(`https://pncp.gov.br/api/consulta/v1/orgaos/${m[1]}/compras/${m[2]}/${m[3]}`, { family: 4, timeout: 12000 }, (res) => {
        let raw = "";
        res.on("data", (c) => { raw += c; });
        res.on("end", () => { try { resolve(JSON.parse(raw)); } catch { resolve(null); } });
      });
      req.on("error", () => resolve(null));
      req.on("timeout", () => { req.destroy(); resolve(null); });
    });
    if (!d) return n;
    const data = {};
    if (!n.dataEncerramentoProposta && d.dataEncerramentoProposta) data.dataEncerramentoProposta = new Date(d.dataEncerramentoProposta);
    if (n.valorEstimado == null && (d.valorTotalEstimado ?? d.valorTotalHomologado) != null) data.valorEstimado = d.valorTotalEstimado ?? d.valorTotalHomologado;
    if (!Object.keys(data).length) return n;
    await prisma.pncpNotification.updateMany({ where: { pncpId: n.pncpId }, data }).catch(() => {});
    return { ...n, ...data };
  } catch { return n; }
}

function normalizeWaNumber(raw) {
  const d = (raw ?? "").replace(/\D/g, "");
  if (!d) return null;
  const local = d.startsWith("55") ? d.slice(2) : d;
  if (local.length === 11 && local[2] === "9") return "55" + local;
  if (local.length === 10 && /[6-9]/.test(local[2])) return "55" + local;
  return null;
}

async function evo(path, body) {
  const res = await fetch(`${EVO}${path}`, {
    method: body ? "POST" : "GET",
    headers: { apikey: KEY, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`evo ${path}: ${res.status} ${await res.text().catch(() => "")}`.slice(0, 200));
  return res.json().catch(() => ({}));
}

const sendText = (numero, text) =>
  evo(`/message/sendText/${INST}`, { number: numero, text, delay: 1200 });

const sendList = (numero, payload) =>
  evo(`/message/sendList/${INST}`, { number: numero, delay: 1200, ...payload });

// Envia arquivo (PDF do edital) — a Evolution baixa a URL e manda como documento
const sendDoc = (numero, url, fileName, caption) =>
  evo(`/message/sendMedia/${INST}`, { number: numero, mediatype: "document", media: url, fileName, caption: caption || "", delay: 800 });

// Banner BF: base64 manda direto (sem depender de URL pública)
let bfBannerB64 = null;
function bfBanner() {
  if (!bfBannerB64) {
    bfBannerB64 = fs.readFileSync(path.join(process.cwd(), "public", "black-friday-banner.jpg")).toString("base64");
  }
  return bfBannerB64;
}
const bfEnviado = new Map(); // orgId → ts (1 banner/dia por conta, não spamma)
async function sendBfBanner(numero, orgId, caption) {
  const last = bfEnviado.get(orgId) || 0;
  if (Date.now() - last < 24 * 3600e3) return;
  await evo(`/message/sendMedia/${INST}`, {
    number: numero, mediatype: "image", media: bfBanner(),
    fileName: "black-friday.jpg", caption: caption || "", delay: 800,
  });
  bfEnviado.set(orgId, Date.now());
}

async function ntfy(texto, title = "LiciteAgora WA") {
  if (!NTFY) return;
  await fetch(`https://ntfy.sh/${encodeURIComponent(NTFY)}`, {
    method: "POST",
    headers: { "Content-Type": "text/plain; charset=utf-8", Title: title },
    body: texto,
    signal: AbortSignal.timeout(10000),
  }).catch(() => {});
}

// ── Magic link (portado de lib/magic-link.ts — mesma regra) ───────────────
const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "https://www.liciteagora.com.br")
  .replace(/[^\x20-\x7E]/g, "")
  .replace(/\/+$/, "");
const MAGIC_NEXT_ALLOWLIST = ["/alerts", "/pncp", "/config/plan", "/meu-desempenho", "/checkout", "/welcome", "/atas", "/bids", "/certidoes", "/monitor", "/buscador", "/"];

async function magicLink(email, next) {
  try {
    const normalized = email.toLowerCase().trim();
    const u = await prisma.user.findFirst({ where: { email: normalized, isActive: true }, select: { id: true } });
    if (!u) return `${APP_URL}${next}`;
    const token = randomBytes(32).toString("hex");
    await prisma.signupToken.create({
      data: {
        token: createHash("sha256").update(token).digest("hex"),
        expiresAt: new Date(Date.now() + 7 * 864e5),
        data: { kind: "magic", userId: u.id, email: normalized },
      },
    });
    const path = next.split(/[?#]/)[0];
    const ok = next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") &&
      MAGIC_NEXT_ALLOWLIST.some((a) => path === a || path.startsWith(`${a}/`));
    const url = new URL(`${APP_URL}/api/auth/magic`);
    url.searchParams.set("token", token);
    url.searchParams.set("e", normalized);
    url.searchParams.set("next", ok ? next : "/alerts");
    return url.toString();
  } catch {
    return `${APP_URL}${next}`;
  }
}

const brl = (v) => (v == null ? null : `R$ ${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`);
const dia = (d) => (d ? new Date(d).toLocaleDateString("pt-BR") : null);
const dias = (d) => Math.ceil((new Date(d) - Date.now()) / 86400000);
const clip = (s, n) => (s && s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s || "");

// ── Arquivos gerados (PDF parecer / XLSX itens) servidos pro Evolution baixar ──
// O container da Evolution alcança o host via host.docker.internal:8787
const FILE_BASE = (process.env.WA_FILE_BASE_URL || "http://host.docker.internal:8787").replace(/\/+$/, "");
const dlStore = new Map(); // token -> { path, name, mime, exp }
const dlPut = (filePath, name, mime) => {
  const token = randomBytes(12).toString("hex");
  dlStore.set(token, { path: filePath, name, mime, exp: Date.now() + 10 * 60e3 });
  return `${FILE_BASE}/dl/${token}`;
};
// varre tokens/arquivos expirados a cada minuto (tmp não pode acumular)
setInterval(() => {
  const now = Date.now();
  for (const [k, f] of dlStore) {
    if (f.exp < now) {
      dlStore.delete(k);
      fs.unlink(f.path, () => {});
    }
  }
}, 60e3).unref();

const cleanTxt = (s) => (typeof s === "string" ? s.replace(/\*\*/g, "").replace(/\s+/g, " ").trim() : "");
const firstVal = (...vals) =>
  vals.find((v) => {
    if (v == null) return false;
    if (typeof v === "string") return v.trim().length > 0;
    if (typeof v === "object") return Object.keys(v).length > 0;
    return true;
  });

// Renderiza um bloco do parecer (string ou objeto) como HTML seguro
function blockHtml(value) {
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  if (value == null) return "";
  if (typeof value === "string") {
    return `<div style="white-space:pre-wrap;font-size:10.5px;line-height:1.55;color:#1e293b">${esc(cleanTxt(value) || value)}</div>`;
  }
  if (Array.isArray(value)) {
    return `<ul style="margin:4px 0 8px 18px;font-size:10.5px">${value.map((v) => `<li>${esc(typeof v === "object" ? JSON.stringify(v) : String(v))}</li>`).join("")}</ul>`;
  }
  if (typeof value === "object") {
    return `<dl style="margin:4px 0 8px">${Object.entries(value)
      .map(([k, v]) => `<div style="margin-bottom:3px"><dt style="display:inline;font-weight:700;color:#475569">${esc(k)}:</dt> <dd style="display:inline;color:#1e293b">${esc(v == null ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v))}</dd></div>`)
      .join("")}</dl>`;
  }
  return `<div style="font-size:10.5px">${esc(String(value))}</div>`;
}

// HTML do parecer para PDF (mesma lógica da página /bids/[id]/parecer)
function parecerHtml(lic) {
  const de = lic.dadosEstruturados && typeof lic.dadosEstruturados === "object" ? lic.dadosEstruturados : null;
  const cab = lic.cabecalho && typeof lic.cabecalho === "object" ? lic.cabecalho : null;
  const analise = de?.analise || {};
  const resumoExec = analise.resumoExecutivo || {};
  const bid = lic.bid;
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const propItems = bid?.proposal?.flatMap((p) => p.proposalItem || []) || [];
  const bidItems = bid?.bidItem || [];
  const extItems = Array.isArray(lic.itensExtraidos) ? lic.itensExtraidos : Array.isArray(de?.itens) ? de.itens : [];
  const itens =
    propItems.length > 0
      ? propItems.map((it, i) => ({ num: it.codigoItem || it.loteItem || i + 1, desc: it.descricaoItem || "—", un: "UN", qtd: it.quantidadeItem ?? "—", vu: it.valorOrcado ?? it.valorUnitario ?? "—", vt: "—" }))
      : bidItems.length > 0
      ? bidItems.map((it, i) => ({ num: i + 1, desc: it.description, un: it.unit || "UN", qtd: it.quantity, vu: it.referencePrice ?? "—", vt: "—" }))
      : extItems.map((it, i) => ({ num: it.numero || i + 1, desc: it.descricaoTecnica || it.descricao || "—", un: it.unidade || it.unit || "UN", qtd: it.quantidade ?? it.quantity ?? "—", vu: it.valorUnitarioEstimado ?? "—", vt: it.valorTotalEstimado ?? "—" }));

  const brlF = (v) => {
    const n = typeof v === "string" ? parseFloat(v.replace(/[^\d,.-]/g, "").replace(",", ".")) : Number(v);
    return Number.isFinite(n) ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : v != null && v !== "" ? esc(v) : "—";
  };

  const info = [
    ["Órgão", lic.orgao || bid?.orgao],
    ["CNPJ do órgão", resumoExec.cnpj || analise.cnpj],
    ["Modalidade", firstVal(cab?.modalidade, de?.cabecalho?.modalidade, resumoExec.modalidade)],
    ["Número do Edital", firstVal(cab?.numeroEdital, lic.numeroEdital, de?.cabecalho?.numeroEdital, resumoExec.numeroCompleto)],
    ["Processo", firstVal(cab?.numeroProcesso, lic.numeroProcesso, de?.cabecalho?.numeroProcesso)],
    ["Ano", firstVal(cab?.ano, lic.ano, de?.cabecalho?.ano)],
    ["Valor estimado", firstVal(resumoExec.valorEstimadoTotal, de?.cabecalho?.valorEstimado, cab?.valorEstimado)],
    ["Sessão pública", firstVal(resumoExec.dataHoraSessao, analise.dataHoraSessao, de?.dataEncerramento)],
    ["Publicação", firstVal(de?.dataPublicacao, cab?.dataPublicacao)],
    ["Portal", firstVal(cab?.portalEletronico, resumoExec.portal)],
    ["Empresa participante", bid?.company?.name || lic.importJob?.company?.name],
  ].filter(([, v]) => v != null && v !== "");

  const secoes = [
    ["1. Identificação", firstVal(lic.bloco1_identificacao, de?.bloco_1_resumo_executivo, analise.bloco1_identificacao)],
    ["2. Objeto", firstVal(lic.bloco2_objeto, de?.bloco2_objeto, analise.bloco2_objeto, lic.description || bid?.description)],
    ["3. Resumo Executivo", firstVal(lic.resumoExecutivo, de?.resumoExecutivo, resumoExec)],
    ["4. Pontos Críticos e Riscos", firstVal(lic.pontosCriticos, de?.pontosCriticos, de?.bloco_2_pontos_criticos)],
    ["5. Documentos de Habilitação", firstVal(lic.documentosHabilitacao, de?.documentosHabilitacao, de?.bloco_4_habilitacao, lic.bloco3_habilitacao_juridica, analise.bloco3_habilitacao_juridica)],
    ["6. Qualificação Econômica", firstVal(lic.bloco4_qualificacao_economica, analise.bloco4_qualificacao_economica)],
    ["7. Qualificação Técnica", firstVal(lic.bloco5_qualificacao_tecnica, analise.bloco5_qualificacao_tecnica)],
    ["8. Sanções", firstVal(lic.bloco6_sancoes, analise.bloco6_sancoes)],
    ["9. Pagamento", firstVal(lic.bloco7_pagamento, analise.bloco7_pagamento)],
    ["10. Estrutura da Proposta", firstVal(lic.estruturaProposta, de?.estruturaProposta, de?.bloco_3_estruturacao_proposta)],
    ["11. Checklist de Participação", firstVal(de?.checklist, de?.bloco_5_checklist_participacao)],
    ["12. Análise Jurídica e Estratégica", firstVal(lic.analiseJuridica, de?.analiseJuridica, de?.bloco_6_analise_juridica_estrategica)],
    ["13. Sugestões Táticas", firstVal(lic.estrategiaRecomendada, de?.sugestoesTaticas, de?.bloco_7_sugestoes_taticas)],
    ["14. Alertas", firstVal(lic.bloco8_alertas, analise.bloco8_alertas, lic.cronograma)],
  ].filter(([, v]) => v != null);

  const itensRows = itens
    .map(
      (it) => `<tr>
        <td style="border:1px solid #cbd5e1;padding:3px 5px">${esc(it.num)}</td>
        <td style="border:1px solid #cbd5e1;padding:3px 5px">${esc(it.desc)}</td>
        <td style="border:1px solid #cbd5e1;padding:3px 5px;text-align:center">${esc(it.un)}</td>
        <td style="border:1px solid #cbd5e1;padding:3px 5px;text-align:right">${typeof it.qtd === "number" ? it.qtd.toLocaleString("pt-BR") : esc(it.qtd)}</td>
        <td style="border:1px solid #cbd5e1;padding:3px 5px;text-align:right">${brlF(it.vu)}</td>
        <td style="border:1px solid #cbd5e1;padding:3px 5px;text-align:right">${brlF(it.vt)}</td>
      </tr>`
    )
    .join("");

  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><style>
    @page { size: A4; margin: 14mm; }
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; font-size: 11px; }
    h1 { font-size: 17px; margin: 4px 0; }
    h2 { font-size: 12px; text-transform: uppercase; color: #1e3a8a; border-bottom: 1px solid #1e3a8a; padding-bottom: 3px; margin: 18px 0 6px; }
    table.info td { padding: 2px 6px 2px 0; vertical-align: top; }
    table.info .k { font-weight: 700; color: #475569; width: 130px; }
    table.itens { width: 100%; border-collapse: collapse; font-size: 9.5px; margin-top: 4px; }
    table.itens th { background: #1e3a8a; color: #fff; padding: 4px 5px; text-align: left; }
    .sec { page-break-inside: avoid; }
    .footer { margin-top: 24px; padding-top: 8px; border-top: 1px solid #cbd5e1; font-size: 8.5px; color: #94a3b8; text-align: center; }
  </style></head><body>
    <p style="font-size:9px;letter-spacing:2px;color:#1e3a8a;font-weight:700;margin:0">LICITEAGORA · ANÁLISE DO EDITAL COM IA</p>
    <h1>${esc(cleanTxt(lic.bloco2_objeto) || cleanTxt(de?.bloco2_objeto) || cleanTxt(bid?.description) || "Análise do Edital")}</h1>
    <p style="margin:0 0 10px;color:#475569">${esc(lic.orgao || bid?.orgao || "")}</p>
    <h2>Dados da Licitação</h2>
    <table class="info">${info.map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td>${esc(String(v))}</td></tr>`).join("")}</table>
    ${secoes.map(([t, v]) => `<div class="sec"><h2>${esc(t)}</h2>${blockHtml(v)}</div>`).join("")}
    ${itens.length ? `<div class="sec"><h2>Itens da Licitação (${itens.length})</h2><table class="itens"><thead><tr><th style="width:8%">Nº</th><th>Descrição</th><th style="width:8%;text-align:center">Un</th><th style="width:10%;text-align:right">Qtd</th><th style="width:14%;text-align:right">Vl. Unit.</th><th style="width:14%;text-align:right">Vl. Total</th></tr></thead><tbody>${itensRows}</tbody></table></div>` : ""}
    <div class="footer">Análise gerada por IA — revise sempre o edital original antes de decidir. Fonte: PNCP. liciteagora.com.br</div>
  </body></html>`;
}

let _browser = null;
async function pdfBuffer(html) {
  const puppeteer = (await import("puppeteer")).default;
  if (!_browser) _browser = await puppeteer.launch({ headless: true, args: ["--disable-gpu", "--no-sandbox"] });
  const page = await _browser.newPage();
  try {
    await page.setContent(html, { waitUntil: "networkidle0", timeout: 30000 });
    return Buffer.from(await page.pdf({ format: "A4", printBackground: true, margin: { top: "14mm", bottom: "14mm", left: "14mm", right: "14mm" } }));
  } finally {
    await page.close().catch(() => {});
  }
}

// Carrega a Licitacoes completa (mesma estrutura do getBidById) a partir da notificação
async function licitacaoDaNotificacao(n) {
  if (!n?.importJobId) return null;
  const job = await prisma.importJob.findUnique({
    where: { id: n.importJobId },
    include: { Licitacoes: { include: { bid: { include: { bidItem: true, proposal: { include: { proposalItem: true } }, company: true } }, importJob: { include: { company: true } } } } },
  });
  return job?.Licitacoes || null;
}

// Análise automática via /api/internal/wa-analyze (mesmo pipeline do site:
// baixa TODOS os anexos PNCP, extrai texto de cada um, roda a IA com a cota
// da org e persiste Licitação+Bid+Proposta). Dispara em background — o
// cliente recebe "analisando..." na hora e o resultado chega depois.
const analiseEmAndamento = new Map(); // notificationId -> ts

async function dispararAnaliseWa(numero, n, link) {
  const fail = (msg) => sendText(numero, msg).catch(() => {});
  try {
    // sem CRON_SECRET o endpoint só aceita em dev (NODE_ENV!=production);
    // em produção sem secret ele responde 503 e caímos na msg de erro abaixo
    const r = await fetch(`${(process.env.WA_INTERNAL_APP_URL || APP_URL).replace(/\/+$/, "")}/api/internal/wa-analyze`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.CRON_SECRET || "wa-service"}` },
      body: JSON.stringify({ notificationId: n.id }),
      signal: AbortSignal.timeout(300_000),
    });
    const j = await r.json().catch(() => ({}));
    if (j?.ok) {
      const fresh = await prisma.pncpNotification.findUnique({ where: { id: n.id } });
      const lic = fresh ? await licitacaoDaNotificacao(fresh) : null;
      const resumo = lic?.resumoExecutivo ? clip(lic.resumoExecutivo, 600) : "";
      const crit = clip((lic?.pontosCriticos || "").replace(/\s+/g, " "), 280);
      const nItens = Array.isArray(lic?.itensExtraidos) ? lic.itensExtraidos.length : 0;
      const lidos = Array.isArray(j.arquivosLidos) ? j.arquivosLidos.length : 0;
      // parecer vai como PDF anexado — o cliente não precisa abrir link
      if (lic) {
        try {
          const { writeFileSync, mkdtempSync } = await import("node:fs");
          const { tmpdir } = await import("node:os");
          const nodePath = await import("node:path");
          const dir = mkdtempSync(nodePath.join(tmpdir(), "wa-pdf-"));
          const file = nodePath.join(dir, "parecer.pdf");
          writeFileSync(file, await pdfBuffer(parecerHtml(lic)));
          const url = dlPut(file, "parecer-edital.pdf", "application/pdf");
          const nome = (lic.numeroEdital || lic.orgao || "edital").replace(/[^\w\s.-]/g, "").slice(0, 40);
          await sendDoc(numero, url, `parecer-${nome}.pdf`, `📄 Parecer do edital — ${clip(lic.orgao || "", 50)}`);
        } catch (e) {
          console.error("parecer pdf:", e.message);
        }
      }
      await fail(
        `✅ *Leitura pronta!*${lidos > 1 ? `\n📚 Analisei ${lidos} documentos do edital` : ""}${nItens ? `\n📦 ${nItens} itens encontrados` : ""}\n\n${resumo ? resumo + "\n\n" : ""}${crit ? `⚠️ *Atenção:* ${crit}\n\n` : ""}📄 Parecer completo enviado acima ↑\n\nAgora você pode pedir:\n📊 *planilha* · itens em Excel\n📑 *proposta* · montar proposta\n\n*editais* · outro edital · *menu*`
      );
      return;
    }
    const motivo = String(j?.motivo || "");
    if (j?.code === "ai_limit") {
      await fail(`📊 Suas análises de IA do mês acabaram (${j.used ?? "?"}/${j.limit ?? "?"}). Faz upgrade do plano pra continuar:\n\n${await link("/config/plan")}\n\n*menu*`);
    } else if (/avaliação encerrado|avaliação|trial/i.test(motivo)) {
      await fail(`⏳ Seu período de teste encerrou — a leitura completa fica disponível ao reativar. Me avisa que eu te ajudo:\n\n${await link("/config/plan")}`);
    } else if (j?.code === "org_blocked" || /suspens|cancelad/i.test(motivo)) {
      await fail(`⚠️ Sua conta está ${j?.motivo === "CANCELLED" ? "cancelada" : "suspensa"} — fala com o suporte pra reativar e eu já rodo a leitura.`);
    } else if (j?.code === "no_files" || j?.code === "no_text") {
      await fail(`📄 Não consegui extrair o texto dos arquivos desse edital agora. Tenta pela plataforma:\n\n${await link("/pncp")}\n\n*baixar* · *itens* · *menu*`);
    } else {
      await fail(`⚠️ Não consegui concluir a leitura agora${motivo ? ` (${clip(motivo, 120)})` : ""}. Tenta de novo em instantes ou abre o edital na plataforma:\n\n${await link("/pncp")}\n\n*baixar* · *itens* · *menu*`);
    }
  } catch (e) {
    console.error("dispararAnaliseWa:", e?.message || e);
    await fail(`⚠️ A análise falhou ou demorou demais — tenta de novo em instantes ou abre o edital na plataforma:\n\n${await link("/pncp")}`).catch(() => {});
  } finally {
    analiseEmAndamento.delete(n.id);
  }
}

// Gera XLSX da licitação (mesma lógica de /api/bids/[id]/export)
async function xlsxBuffer(lic) {
  const { createRequire } = await import("node:module");
  const require2 = createRequire(import.meta.url);
  const XLSX = require2("xlsx");
  const de = lic.dadosEstruturados && typeof lic.dadosEstruturados === "object" ? lic.dadosEstruturados : null;
  const cab = lic.cabecalho && typeof lic.cabecalho === "object" ? lic.cabecalho : null;
  const analise = de?.analise || {};
  const resumoExec = analise.resumoExecutivo || {};
  const bid = lic.bid;
  const propItems = bid?.proposal?.flatMap((p) => p.proposalItem || []) || [];
  const bidItems = bid?.bidItem || [];
  const extItems = Array.isArray(lic.itensExtraidos) ? lic.itensExtraidos : Array.isArray(de?.itens) ? de.itens : [];
  const num = (v) => {
    if (v == null || v === "") return "";
    const n = typeof v === "string" ? parseFloat(v.replace(/[^\d,.-]/g, "").replace(",", ".")) : Number(v);
    return Number.isFinite(n) ? n : v;
  };
  const rows =
    propItems.length > 0
      ? propItems.map((it, i) => ({ item: i + 1, lote: it.loteItem || "", codigo: it.codigoItem || "", descricao: it.descricaoItem || "", unidade: "UN", quantidade: num(it.quantidadeItem), vu: num(it.valorOrcado ?? it.valorUnitario), vt: num(it.valorTotal), vp: "", vtp: "", marca: it.marca || "", modelo: it.modelo || "" }))
      : bidItems.length > 0
      ? bidItems.map((it, i) => ({ item: i + 1, lote: "", codigo: "", descricao: it.description || "", unidade: it.unit || "UN", quantidade: num(it.quantity), vu: num(it.referencePrice), vt: it.referencePrice != null && it.quantity != null ? Number((it.referencePrice * it.quantity).toFixed(2)) : "", vp: "", vtp: "", marca: "", modelo: "" }))
      : extItems.map((it, i) => ({ item: it.numero || i + 1, lote: "", codigo: "", descricao: it.descricaoTecnica || it.descricao || "", unidade: it.unidade || it.unit || "UN", quantidade: num(it.quantidade ?? it.quantity), vu: num(it.valorUnitarioEstimado ?? it.valorUnitario), vt: num(it.valorTotalEstimado ?? it.valorTotal), vp: "", vtp: "", marca: "", modelo: "" }));

  const wb = XLSX.utils.book_new();
  const info = [
    ["ÓRGÃO", lic.orgao || bid?.orgao || ""],
    ["CNPJ DO ÓRGÃO", resumoExec.cnpj || ""],
    ["MODALIDADE", firstVal(cab?.modalidade, de?.cabecalho?.modalidade, resumoExec.modalidade)],
    ["NÚMERO DO EDITAL", firstVal(cab?.numeroEdital, lic.numeroEdital, de?.cabecalho?.numeroEdital, resumoExec.numeroCompleto)],
    ["NÚMERO DO PROCESSO", firstVal(cab?.numeroProcesso, lic.numeroProcesso, de?.cabecalho?.numeroProcesso)],
    ["ANO", firstVal(cab?.ano, lic.ano, de?.cabecalho?.ano)],
    ["OBJETO", cleanTxt(lic.bloco2_objeto) || cleanTxt(bid?.description) || ""],
    ["VALOR ESTIMADO TOTAL", firstVal(resumoExec.valorEstimadoTotal, de?.cabecalho?.valorEstimado, cab?.valorEstimado)],
    ["DATA/HORA DA SESSÃO", firstVal(resumoExec.dataHoraSessao, analise.dataHoraSessao, de?.dataEncerramento)],
    ["EMPRESA PARTICIPANTE", bid?.company?.name || lic.importJob?.company?.name || ""],
    ["GERADO EM", new Date().toLocaleString("pt-BR")],
  ];
  const wsInfo = XLSX.utils.aoa_to_sheet([["LICITEAGORA — PLANILHA DE ITENS DA LICITAÇÃO"], [], ...info.map(([k, v]) => [k, v == null ? "" : String(v)])]);
  wsInfo["!cols"] = [{ wch: 26 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(wb, wsInfo, "Licitação");
  const wsItens = XLSX.utils.json_to_sheet(rows, { header: ["ITEM", "LOTE", "CÓDIGO DO ITEM", "DESCRIÇÃO DO ITEM", "UNIDADE", "QUANTIDADE", "VALOR UNIT. ESTIMADO", "VALOR TOTAL ESTIMADO", "VALOR UNIT. PROPOSTO", "VALOR TOTAL PROPOSTO", "MARCA", "MODELO"] });
  wsItens["!cols"] = [{ wch: 8 }, { wch: 8 }, { wch: 16 }, { wch: 60 }, { wch: 10 }, { wch: 12 }, { wch: 18 }, { wch: 20 }, { wch: 18 }, { wch: 20 }, { wch: 14 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, wsItens, "Itens da Proposta");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
}

// ── Máquina de estado da conversa (fluxo editais) ─────────────────────────
// sess: numero → { step: "uf"|"nicho"|"lista"|"detalhe", ufs, kws, ufSel,
//                  notifs, sel, ts } — expira em 15 min sem interação
const sess = new Map();
const sessGet = (n) => {
  const s = sess.get(n);
  if (!s) return null;
  if (Date.now() - s.ts > 15 * 60e3) { sess.delete(n); return null; }
  s.ts = Date.now();
  return s;
};
const sessSet = (n, s) => sess.set(n, { ...s, ts: Date.now() });

// pncpUrl: https://pncp.gov.br/app/editais/{cnpj}/{ano}/{seq}
const pncpParts = (url) => (url || "").match(/editais\/(\d+)\/(\d{4})\/(\d+)/);

async function pncpItens(pncpUrl, limite = 15) {
  const m = pncpParts(pncpUrl);
  if (!m) return null;
  const r = await fetch(
    `https://pncp.gov.br/api/pncp/v1/orgaos/${m[1]}/compras/${m[2]}/${m[3]}/itens?pagina=1&tamanhoPagina=${limite}`,
    { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20000) }
  ).catch(() => null);
  if (!r?.ok) return null;
  const j = await r.json().catch(() => null);
  return j?.itens || j?.resultado || (Array.isArray(j) ? j : null);
}

// Compara texto ignorando acento/caso — aceita "informática" = "informatica"
const norm = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();


const UF_NOMES = {
  AC: "acre", AL: "alagoas", AP: "amapa", AM: "amazonas", BA: "bahia", CE: "ceara",
  DF: "distrito federal", ES: "espirito santo", GO: "goias", MA: "maranhao",
  MT: "mato grosso", MS: "mato grosso do sul", MG: "minas gerais", PA: "para",
  PB: "paraiba", PR: "parana", PE: "pernambuco", PI: "piaui", RJ: "rio de janeiro",
  RN: "rio grande do norte", RS: "rio grande do sul", RO: "rondonia", RR: "roraima",
  SC: "santa catarina", SP: "sao paulo", SE: "sergipe", TO: "tocantins",
};

// Unicode não tem bandeira de estado — cada UF vira a combinação das cores
// oficiais da sua bandeira em quadrados coloridos
const UF_BANDEIRA = {
  AC: "🟩🟨", AL: "🟦⬜🟥", AP: "🟦🟩🟨", AM: "🟥⬜🟦", BA: "🟥⬜", CE: "🟦🟩🟨",
  DF: "🟩⬜", ES: "🟦⬜🟩", GO: "🟩🟨", MA: "🟥⬜⬛", MT: "🟦⬜🟩",
  MS: "🟦⬜🟩🟨", MG: "🟥⬜🟩", PA: "🟥⬜🟦", PB: "🟥⬛⬜", PR: "🟦⬜🟩",
  PE: "🟦🟥🟨⬜", PI: "🟦🟨🟩🟥", RJ: "🟦⬜", RN: "🟩🟨🟦", RS: "🟩🟥🟨",
  RO: "🟦🟨⭐", RR: "🟦⬜🟩🟨", SC: "🟥⬜🟩", SP: "⬛⬜🟥", SE: "🟩🟨🟦",
  TO: "🟦🟨⬜",
};

// Mesmas regras de nicho de app/api/market-price/top-nichos-regiao —
// ranqueia o que mais se compra numa UF a partir do PncpContratoCache
const NICHO_RULES = [
  { nicho: "TI", terms: ["computador", "notebook", "impressora", "software", "switch", "licenca", "hardware", "datacenter", "data center", "servidor de dados", "servidor web"] },
  { nicho: "Saúde", terms: ["hospital", "medic", "ambulator", "insumo hospitalar", "laborator", "odontolog", "enferm", "equipamento medico"] },
  { nicho: "Mobiliário", terms: ["cadeira", "mesa", "armario", "estante", "mobiliario", "gaveteiro"] },
  { nicho: "Limpeza", terms: ["limpeza", "detergente", "sabao", "desinfetante", "higiene", "coleta de residuo"] },
  { nicho: "Alimentos", terms: ["alimento", "merenda", "generos", "genero alimentici", "arroz", "feijao", "carne", "leite"] },
  { nicho: "Construção", terms: ["cimento", "tijolo", "obra", "construcao", "manutencao predial", "brita"] },
  { nicho: "Veículos", terms: ["veiculo", "automovel", "onibus", "caminhao", "combustivel"] },
  { nicho: "Papelaria", terms: ["papel", "caneta", "caderno", "toner", "cartucho"] },
  { nicho: "Segurança", terms: ["vigilancia", "seguranca patrimonial", "portaria", "monitoramento de"] },
  { nicho: "Telefonia", terms: ["telefonia", "internet", "banda larga", "fibra optica", "link dedicado"] },
  { nicho: "Uniformes", terms: ["uniforme", "farda", "epi", "calcado de seguranca"] },
  { nicho: "Educação", terms: ["escolar", "educacao", "didatico", "material pedagogico"] },
  { nicho: "Manutenção", terms: ["manutencao", "reforma", "reparo"] },
  { nicho: "Serviços", terms: ["consultoria", "terceirizacao", "locacao de", "suporte tecnico"] },
];

const NICHO_ICONE = {
  TI: "💻", "Saúde": "🏥", "Mobiliário": "🪑", "Limpeza": "🧹", "Alimentos": "🍎",
  "Construção": "🏗️", "Veículos": "🚗", "Papelaria": "📝", "Segurança": "🛡️",
  "Telefonia": "📡", "Uniformes": "👕", "Educação": "🎓", "Manutenção": "🔧",
  "Serviços": "🤝", Outros: "📦",
};
const iconeNicho = (n) => NICHO_ICONE[n] || "📦";

const NICHO_STOP = new Set(["de", "da", "do", "das", "dos", "para", "com", "sem", "em", "por", "no", "na", "nos", "nas", "e", "ou", "a", "o", "as", "os"]);

// Termos de rito/procedimento — nunca são nicho ("Aquisição de...", "Contratação...")
const NICHO_GENERICO = new Set([
  "aquisicao", "aquisicoes", "contratacao", "contratacoes", "contrato", "pedido",
  "pedidos", "empenho", "empenhos", "sistema", "sistemas", "licitanet", "pncp",
  "registro", "registros", "preco", "precos", "processo", "selecao", "publica",
  "publico", "licitacao", "licitacoes", "edital", "objeto", "futura", "futuras",
  "eventual", "eventuais", "continuado", "continuada", "anual", "parcelamento",
  "execucao", "fornecimento", "prestacao", "empresa", "especializada", "juridica",
  "fisica", "escolha", "fornecedor", "fornecedores", "item", "itens", "lote",
  "outros", "diversos", "varios", "municipio", "municipal", "estadual", "federal",
  "material", "materiais", "equipamento", "equipamentos", "genero", "generos",
  "gerado", "gerada", "permanente", "permanentes", "valor", "valores",
  "parcelada", "parcelado", "credenciamento", "produto", "produtos",
  "servico", "servicos", "insumo", "insumos", "demanda", "mensal",
  "emergencial", "prazo", "complemento", "aditivo", "segundo", "terceiro",
  "primeiro", "bens", "unidade", "unidades", "partir", "consumo", "utilizada",
  "utilizado", "destinados", "destinadas", "destinado", "trata", "imediato",
  "solicitacao", "presente", "alienacao", "finalidade", "reforcamento",
  "resultado", "atender", "atendimento", "mercadorias", "pregao", "alocacao",
  "chamamento", "visando", "conforme", "referente", "aprovacao", "exercicio",
  "orcamentaria", "dispensa", "inexigibilidade", "adesao", "ata",
]);

const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function inferNicho(descricao) {
  const txt = norm(descricao);
  // prefixo à esquerda só — "medic" casa "medicamentos", "combustivel" casa "combustiveis"
  for (const r of NICHO_RULES) {
    if (r.terms.some((t) => new RegExp(`(^|[^a-z0-9])${escRe(t)}`).test(txt))) return r.nicho;
  }
  const terms = txt.split(/[^a-z0-9]+/).filter((t) => t.length >= 4 && !/^\d/.test(t) && !NICHO_STOP.has(t) && !NICHO_GENERICO.has(t));
  if (!terms.length) return "Outros";
  return terms[0].charAt(0).toUpperCase() + terms[0].slice(1);
}

// Filtro "edital aberto": disputa hoje ou depois (null = prazo desconhecido, mantém)
const abertoWhere = () => ({
  OR: [{ dataEncerramentoProposta: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } }, { dataEncerramentoProposta: null }],
});

// Cache em memória das consultas caras — ranking de nichos (15min) e listas de
// editais abertos (10min). Armazena a PROMISE em voo: com N usuários clicando
// ao mesmo tempo, só a 1ª requisição vai ao banco — as demais aguardam o mesmo
// resultado (coalescing). Sem isso, 100 misses simultâneos = 100 queries.
const cache = new Map();
function cached(key, ttlMs, loader) {
  const e = cache.get(key);
  if (e && Date.now() - e.ts <= ttlMs) return e.prom ?? Promise.resolve(e.data);
  const prom = Promise.resolve()
    .then(loader)
    .then((data) => { cache.set(key, { ts: Date.now(), data }); return data; })
    .catch((err) => { cache.delete(key); throw err; });
  cache.set(key, { ts: Date.now(), prom });
  return prom;
}

// Top nichos de uma UF — conta EDITAIS ABERTOS no radar global (dedup pncpId),
// não contratos fechados. Quando passa a data da disputa, sai da conta sozinho.
async function topNichosUf(uf, limite = 12) {
  return cached(`nichos:${uf || "BR"}`, 15 * 60e3, async () => {
    const rows = await prisma.pncpNotification.findMany({
      where: { ...(uf ? { uf } : {}), ...abertoWhere() },
      distinct: ["pncpId"],
      select: { objeto: true },
      take: 5000,
    });
    const count = new Map();
    const nomeDe = new Map(); // norm → nome bonito (dedup "Servicos" = "Serviços")
    for (const c of rows) {
      const n = inferNicho(c.objeto || "");
      if (n === "Outros") continue;
      const key = norm(n).replace(/s$/, "");
      count.set(key, (count.get(key) || 0) + 1);
      if (!nomeDe.has(key) || /[áéíóúâêôãç]/i.test(n)) nomeDe.set(key, n);
    }
    return [...count.entries()]
      .filter(([, d]) => d >= 2) // corta palavras isoladas (edital aberto é escasso)
      .sort((a, b) => b[1] - a[1])
      .slice(0, limite)
      .map(([key, n]) => ({ nicho: nomeDe.get(key) || key, n }));
  });
}

// Termos de busca de um nicho (regra fixa ou palavra livre digitada)
function termosDoNicho(nichoNome) {
  const rule = NICHO_RULES.find((r) => norm(r.nicho) === norm(nichoNome));
  return rule ? rule.terms : [norm(nichoNome)];
}

// Junta itens em linhas de ~48 chars sem quebrar palavra
function packLines(items, largura = 48) {
  const linhas = [];
  let linha = "";
  for (const item of items) {
    if (linha && (linha + item + " · ").length > largura) { linhas.push(linha.replace(/ · $/, "")); linha = ""; }
    linha += item + " · ";
  }
  if (linha) linhas.push(linha.replace(/ · $/, ""));
  return linhas.join("\n");
}

// Resolve o Bid importado a partir da notificação do radar (quando existe)
async function bidDaNotificacao(n) {
  if (!n?.importJobId) return null;
  const job = await prisma.importJob.findUnique({
    where: { id: n.importJobId },
    include: { Licitacoes: true },
  });
  const lic = job?.Licitacoes;
  return lic ? prisma.bid.findUnique({ where: { licitacaoId: lic.id } }) : null;
}

// Resolve TODOS os arquivos do edital no PNCP — mesma lógica de
// app/api/pncp-anexos: GET pncp-api/v1/.../arquivos → array com uri/url.
// A porta dinâmica é removida (quebra o download).
async function pncpArquivosEdital(pncpUrl) {
  const m = pncpParts(pncpUrl);
  if (!m) return [];
  const base = `https://pncp.gov.br/pncp-api/v1/orgaos/${m[1]}/compras/${m[2]}/${m[3]}`;
  const r = await fetch(`${base}/arquivos`, {
    headers: { Accept: "application/json", "User-Agent": "LiciteAgora/1.0" },
    signal: AbortSignal.timeout(20000),
  }).catch(() => null);
  if (!r?.ok) return [];
  const lista = await r.json().catch(() => []);
  const arr = Array.isArray(lista) ? lista : lista?.resultado || [];
  if (!arr.length) return [];
  return arr.map((a) => {
    const raw = a.uri || a.url || `${base}/arquivos/${a.sequencialDocumento || a.id}`;
    return {
      url: raw.replace(/:\d+(?=\/)/, ""),
      nome: (() => {
        const base = (a.titulo || a.nomeArquivo || "documento").replace(/[^\w\s.-]/g, "").slice(0, 60);
        return /\.[a-z0-9]{2,5}$/i.test(base) ? base : `${base}.pdf`;
      })(),
      titulo: a.titulo || a.nomeArquivo || "",
    };
  });
}

// Mantido pra compat: primeiro PDF da lista
async function pncpArquivoEdital(pncpUrl) {
  const arr = await pncpArquivosEdital(pncpUrl);
  if (!arr.length) return null;
  const pdf = arr.find((a) => /pdf/i.test(a.titulo)) || arr[0];
  return { url: pdf.url, nome: pdf.nome };
}

// Fluxo guiado: retorna texto ou null (se não estiver em fluxo)
// Garante que exista PncpNotification desta org pro pncpId escolhido —
// clona os campos do registro global quando necessário (upsert pela unique
// organizationId+pncpId). Retorna a notificação pertencente ao usuário.
async function ensureOrgNotification(org, n) {
  const own = await prisma.pncpNotification.findUnique({
    where: { organizationId_pncpId: { organizationId: org.id, pncpId: n.pncpId } },
  });
  if (own) return own;
  const kw = await prisma.pncpKeyword.findFirst({
    where: { organizationId: org.id, isActive: true },
    select: { keyword: true },
  });
  return prisma.pncpNotification.create({
    data: {
      organizationId: org.id,
      keyword: kw?.keyword || n.keyword || "wa-fluxo",
      pncpId: n.pncpId,
      orgaoNome: n.orgaoNome, orgaoCnpj: n.orgaoCnpj, objeto: n.objeto,
      valorEstimado: n.valorEstimado, uf: n.uf, cidade: n.cidade,
      dataPublicacao: n.dataPublicacao, dataEncerramentoProposta: n.dataEncerramentoProposta,
      urlEdital: n.urlEdital, pncpUrl: n.pncpUrl, linkSistemaOrigem: n.linkSistemaOrigem,
      modalidade: n.modalidade, modalidadeCodigo: n.modalidadeCodigo, modalidadeNome: n.modalidadeNome,
      score: n.score, tags: n.tags || [],
    },
  });
}

async function fluxoEditais({ numero, org, user, texto, forceGlobal = false }) {
  // tira asteriscos de markdown — o cliente copia os comandos como aparecem
  // em negrito (*editais*, *RO*) e sem isso o fluxo não reconhecia
  const t = texto.toLowerCase().trim().replace(/\*/g, "").replace(/\s+/g, " ");
  const email = user?.email;
  const link = (next) => (email ? magicLink(email, next) : `${APP_URL}${next}`);
  // "menu"/"voltar"/"sair"/"0" sai do fluxo e reabre o menu; "editais" reinicia
  if (t === "menu" || t === "0" || t === "voltar" || t === "sair" || t === "inicio" || t === "início") {
    sess.delete(numero);
    return consoleReply({ org, user, texto: "menu" });
  }
  let st = sessGet(numero);
  // "editais"/"2" reinicia o fluxo — mas em lista/detalhe o dígito é a
  // ESCOLHA do edital, não comando de restart (bug: "2" apagava a sessão)
  if (/^(editais|2)$/.test(t) && st && !(st.step === "lista" || st.step === "detalhe")) {
    sess.delete(numero);
    st = null;
  }

  // entrada no fluxo
  if (!st) {
    if (!/^(editais|editas|2)$/.test(t) && !/^editais$/.test(t)) return null;
    // 1º mostra os editais que o RADAR DELE já capturou — é o que ele
    // configurou no cadastro, mais relevante que busca genérica por UF.
    // "outros"/forceGlobal pula direto pro fluxo UF→nicho.
    if (!forceGlobal) {
      const proprios = await cached(`own:${org.id}`, 10 * 60e3, () =>
        prisma.pncpNotification.findMany({
          where: { organizationId: org.id, AND: [abertoWhere()] },
          orderBy: [{ isRead: "asc" }, { dataPublicacao: "desc" }],
          take: 5,
        }),
      ).catch(() => []);
      if (proprios.length) {
        const propriosEnr = await Promise.all(proprios.map((x) => enrichNotif(x)));
        sessSet(numero, { step: "lista", notifs: propriosEnr, kwSel: null, own: true });
        const linhas = propriosEnr.map((n, i) => `📄 *${i + 1}.* ${clip(n.objeto || n.orgaoNome, 65)}\n   ${n.orgaoNome?.slice(0, 40) || ""}${n.uf ? ` (${n.uf})` : ""}${n.dataEncerramentoProposta ? `\n   📅 ${dia(n.dataEncerramentoProposta)}` : ""}${brl(n.valorEstimado) ? ` · 💰 ${brl(n.valorEstimado)}` : ""}`).join("\n\n");
        return `📋 *Editais que seu radar já capturou:*$\n\n${linhas}\n\nDigita o número do edital (ex: *1*) ou uma palavra do objeto.\n_Outros editais: digita *outros*_\n\nmenu · voltar ao menu`;
      }
    }
    const kws = await prisma.pncpKeyword.findMany({
      where: { organizationId: org.id, isActive: true },
      orderBy: { createdAt: "asc" },
      take: 40,
    });
    // keywords só servem pra destacar as UFs que ele já monitora — o fluxo
    // não depende mais delas (nichos = top do mercado na UF)
    const ufs = [...new Set(kws.map((k) => k.uf).filter(Boolean))];
    sessSet(numero, { step: "uf", kws, ufs });
    // TODAS as UFs em lista; monitoradas em negrito
    const linhasUf = Object.keys(UF_NOMES).map((u) => `· ${ufs.includes(u) ? `*${u}*` : u} — ${UF_NOMES[u]}`).join("\n");
    return `🗺️ *Qual estado?*\n\n${linhasUf}\n🌐 *brasil* — todo o país\n\nDigita a sigla (ex: *RO*) ou *brasil*.\n\nmenu · voltar ao menu`;
  }

  // passo 1: estado — a pessoa digita a UF, o nome ou "brasil"
  if (st.step === "uf") {
    const m = t.match(/^u(\d)$/); // compat c/ código antigo
    let ufSel;
    if (m) ufSel = m[1] === "0" ? null : st.ufs[Number(m[1]) - 1];
    else if (/^(brasil|todos?|todas|todo o brasil)/.test(t)) ufSel = null;
    else {
      const q = norm(t);
      ufSel = st.ufs.find((u) => u.toLowerCase() === q || norm(UF_NOMES[u]) === q);
      if (ufSel === undefined) {
        const q2 = q.toUpperCase();
        if (/^[A-Z]{2}$/.test(q2) && UF_NOMES[q2]) ufSel = q2; // UF fora dos nichos também vale
      }
      if (ufSel === undefined) return `Não reconheci esse estado. Digita a sigla (ex: *RO*) ou *brasil*.\n\nmenu · voltar ao menu`;
    }
    sessSet(numero, { ...st, step: "nicho", ufSel });
    // top nichos reais da UF (90 dias) — mesmo ranking do site
    const top = await topNichosUf(ufSel, 12);
    sessSet(numero, { ...st, step: "nicho", ufSel, top });
    const lista = top.map((x) => `${iconeNicho(x.nicho)} *${x.nicho}* (${x.n})`).join("\n");
    return `${ufSel ? `📍 ${ufSel}` : "📍 Brasil"} — *nichos com editais abertos:*\n\n${lista || "· nenhum edital aberto agora"}\n🌐 *todos* — todos os nichos\n\nDigita o nicho (ex: *TI*, *saúde*, *cadeira*).\n\nmenu · voltar ao menu`;
  }

  // passo 2: nicho — top do estado, um dos 9 fixos ou palavra livre
  if (st.step === "nicho") {
    const m = t.match(/^e(\d)$/); // compat c/ código antigo
    let kwSel = null;
    if (m) kwSel = m[1] === "0" ? null : (st.top?.[Number(m[1]) - 1]?.nicho ?? null);
    else if (/^(todos?|todas|tudo|qualquer)/.test(t)) kwSel = null;
    else {
      const q = norm(t);
      // aceita: nome do top da UF, nome das 9 regras fixas, ou palavra livre
      kwSel = st.top?.find((x) => norm(x.nicho) === q || norm(x.nicho).includes(q))?.nicho
           ?? NICHO_RULES.find((r) => norm(r.nicho) === q || norm(r.nicho).includes(q))?.nicho;
      // palavra livre exige >=3 chars; nomes curtos válidos ("TI") já casaram acima
      if (!kwSel) {
        const livre = texto.trim();
        if (norm(livre).length < 3) return "Digita o nicho (ex: *TI*, *saúde*, *cadeira*) ou *todos*.\n\nmenu · voltar ao menu";
        kwSel = livre;
      }
    }
    const uf = st.ufSel ?? null;
    // Busca GLOBAL no radar (igual /alerts): dedup por pncpId, sem filtro de org,
    // só editais com disputa ainda por vir (passou o dia, sai da lista)
    const where = { ...(uf ? { uf } : {}), AND: [abertoWhere()] };
    if (kwSel) {
      where.AND.push({ OR: termosDoNicho(kwSel).slice(0, 10).map((term) => ({ objeto: { contains: term, mode: "insensitive" } })) });
    }
    const lck = `lista:${uf || "BR"}:${kwSel ? norm(kwSel) : "*"}`;
    const notifs = await cached(lck, 10 * 60e3, async () => {
      const grupos = await prisma.pncpNotification.groupBy({
        by: ["pncpId"], where,
        orderBy: [{ _max: { dataPublicacao: "desc" } }],
        take: 5,
      });
      const linhasDb = grupos.length
        ? await prisma.pncpNotification.findMany({ where: { pncpId: { in: grupos.map((g) => g.pncpId) } }, orderBy: { dataPublicacao: "desc" } })
        : [];
      const byId = new Map();
      for (const r of linhasDb) if (!byId.has(r.pncpId)) byId.set(r.pncpId, r);
      return grupos.map((g) => byId.get(g.pncpId)).filter(Boolean);
    });
    if (!notifs.length) {
      sessSet(numero, { ...st, step: "nicho" }); // volta pro nicho — tenta outro sem recomeçar
      return `🔍 Nada de *${kwSel ?? "nenhum nicho"}*${uf ? ` em ${uf}` : ""} no radar agora.\n\nTenta outro nicho ou *todos*.\n\nmenu · voltar ao menu`;
    }
    const notifsEnr = await Promise.all(notifs.map((x) => enrichNotif(x)));
    sessSet(numero, { ...st, step: "lista", notifs: notifsEnr, kwSel });
    const linhas = notifsEnr.map((n, i) => `📄 *${i + 1}.* ${clip(n.objeto || n.orgaoNome, 65)}\n   ${n.orgaoNome?.slice(0, 40) || ""}${n.uf ? ` (${n.uf})` : ""}${n.dataEncerramentoProposta ? `\n   📅 ${dia(n.dataEncerramentoProposta)}` : ""}${brl(n.valorEstimado) ? ` · 💰 ${brl(n.valorEstimado)}` : ""}`).join("\n\n");
    return `📋 *Editais — ${kwSel ?? "todos os nichos"}${uf ? ` · ${uf}` : ""}:*\n\n${linhas}\n\nDigita o número do edital (ex: *1*) ou uma palavra do objeto.\n\nmenu · voltar ao menu`;
  }

  // passo 3: detalhe do edital escolhido
  if (st.step === "lista" || st.step === "detalhe") {
    // "outros" sai da lista do radar e abre a busca por UF/nicho
    if (/^(outros|buscar|uf|estado)$/.test(t)) {
      sess.delete(numero);
      return fluxoEditais({ numero, org, user, texto: "editais", forceGlobal: true });
    }
    const dm = t.match(/^d?(\d)$/);
    if (st.step === "lista") {
      let n;
      if (dm) n = st.notifs[Number(dm[1]) - 1];
      else {
        const q = norm(t);
        if (q.length >= 3) {
          n = st.notifs.find((x) => norm(`${x.objeto || ""} ${x.orgaoNome || ""}`).includes(q));
        }
      }
      if (!n) return "Escolhe o edital — digita o *número* (ex: 1) ou uma palavra do objeto.\n\nmenu · voltar ao menu";
      // a lista é global (qualquer org pode ter notificado o mesmo pncpId).
      // *ler/*pdf/*itens* precisam de uma notificação DESTA org — senão a
      // análise cobra a cota de quem é dono do registro alheio (ex.: org suspensa)
      n = await ensureOrgNotification(org, n).catch(() => n);
      n = await enrichNotif(n);
      sessSet(numero, { ...st, step: "detalhe", sel: n });
      const prazo = n.dataEncerramentoProposta ? `📅 Propostas até *${dia(n.dataEncerramentoProposta)}*` : "";
      const val = brl(n.valorEstimado);
      return `📄 *${clip(n.objeto || "", 200)}*\n\n🏛️ ${clip(n.orgaoNome || "", 70)}${n.cidade ? ` — ${n.cidade}` : ""}${n.uf ? `/${n.uf}` : ""}\n${val ? `💰 ${val}\n` : ""}${prazo}\n${n.modalidadeNome ? `📋 ${n.modalidadeNome}` : ""}\n\nO que faço com ele? Digita:\n📥 *baixar* · arquivos do edital em PDF\n📦 *itens* · itens e valores\n🤖 *ler* · leitura do edital com IA\n📄 *pdf* · parecer da IA em PDF\n📊 *planilha* · itens em Excel\n📑 *proposta* · gera sua proposta\n🔙 *menu* · volta ao menu`;
    }
    // ações no detalhe
    const n = st.sel;
    if (!n) { sess.delete(numero); return "Sessão expirada — manda *editais* de novo."; }
    if (t === "b" || t === "baixar" || t === "edital") {
      const arquivos = await pncpArquivosEdital(n.pncpUrl);
      if (arquivos.length) {
        // envia em lotes de 3 por chamada — *baixar* de novo manda o próximo
        // lote (docOffset na sessão). NUNCA linka pncp.gov.br pro cliente.
        const offset = st.docOffset || 0;
        if (offset >= arquivos.length) {
          sessSet(numero, st);
          return `📥 Todos os anexos desse edital já foram enviados acima 🙂\n\n*itens* · *ler* · *pdf* · *proposta* · *menu* voltar ao menu`;
        }
        const MAX_DOCS = 3;
        const lote = arquivos.slice(offset, offset + MAX_DOCS);
        let enviados = 0;
        for (const arq of lote) {
          try {
            await sendDoc(numero, arq.url, arq.nome, `📄 ${clip(n.orgaoNome || "Edital", 55)}`);
            enviados++;
          } catch (e) {
            console.error("sendDoc:", e.message);
            break;
          }
        }
        if (enviados > 0) {
          const novoOffset = offset + enviados;
          const resto = arquivos.length - novoOffset;
          sessSet(numero, { ...st, docOffset: novoOffset }); // mantém o detalhe
          const extra = resto > 0 ? `\n\n📎 Esse edital tem +${resto} anexo(s) — digita *baixar* de novo que eu mando o próximo lote.` : "";
          return `📥 ${enviados === 1 ? "Edital enviado" : `${enviados} arquivos enviados`} acima ↑${extra}\n\n*itens* · *ler* · *pdf* · *proposta* · *menu* voltar ao menu`;
        }
      }
      const arq = await pncpArquivoEdital(n.pncpUrl);
      if (arq?.url) {
        try {
          await sendDoc(numero, arq.url, arq.nome || "edital.pdf", `📄 ${clip(n.orgaoNome || "Edital", 55)}`);
          sessSet(numero, st);
          return `📥 Edital enviado acima ↑\n\n*itens* · *ler* · *pdf* · *proposta* · *menu* voltar ao menu`;
        } catch {}
      }
      return `Não consegui anexar o arquivo agora — tenta *baixar* de novo em instantes.`;
    }
    if (t === "i" || t === "itens") {
      const itens = await pncpItens(n.pncpUrl, 15);
      if (!itens?.length) return `Não consegui puxar os itens desse edital agora.\n\n*baixar* · *ler* · *proposta* · *menu* voltar ao menu`;
      sessSet(numero, st); // mantém o detalhe ativo
      const rows = itens.slice(0, 15).map((it, idx) => {
        const num = String(it.numeroItem ?? idx + 1).padStart(2, "0");
        const desc = clip(it.descricao || it.descricaoItem || "item", 26).padEnd(26, " ");
        const qtdRaw = it.quantidadeItem ?? it.quantidade;
        const qtd = qtdRaw != null ? String(Math.round(qtdRaw)) : "-";
        const v = it.valorUnitarioEstimado ? brl(it.valorUnitarioEstimado) : "-";
        return `${num} ${desc} ${qtd.padStart(5)} ${v}`;
      });
      const total = itens.length > 15 ? `\n(+${itens.length - 15} itens)` : "";
      return `📦 *Itens do edital:*\n\`\`\`Nº Item                      Qtd   V.unit\n${rows.join("\n")}\`\`\`${total}\n\n*baixar* · *ler* · *proposta* · *menu* voltar ao menu`;
    }
    if (t === "p" || t === "proposta") {
      sessSet(numero, st); // mantém o detalhe ativo
      const bid = await bidDaNotificacao(n);
      if (!bid) {
        return `📑 Pra gerar proposta o edital precisa estar importado. Abre aqui e toca em *"Analisar com IA"*:\n\n${await link("/pncp")}\n\n*baixar* · *itens* · *ler* · *proposta*\n*menu* voltar ao menu`;
      }
      let prop = await prisma.proposal.findFirst({ where: { bidId: bid.id } });
      const criada = !prop;
      if (!prop) prop = await prisma.proposal.create({ data: { bidId: bid.id, status: "EM_PREPARACAO" } });
      return `${criada ? "✅ *Proposta criada!*" : "📑 Você já tem proposta nesse edital."}\nStatus: EM_PREPARACAO\n\nContinuar na plataforma:\n${await link(`/proposals/${prop.id}`)}\n\n*baixar* · *itens* · *ler* · *proposta*\n*menu* voltar ao menu`;
    }
    if (t === "l" || t === "ler" || t === "ia" || t === "analisar") {
      sessSet(numero, st); // mantém o detalhe ativo
      // relê — a análise automática pode ter ligado o importJobId depois
      const nFresh = await prisma.pncpNotification.findUnique({ where: { id: n.id } }).catch(() => null);
      const nn = nFresh || n;
      // análise existente? via importJob do notification → Licitacoes
      if (nn.importJobId) {
        const job = await prisma.importJob.findUnique({ where: { id: nn.importJobId }, include: { Licitacoes: true } });
        const lic = job?.Licitacoes;
        const bid = lic ? await prisma.bid.findUnique({ where: { licitacaoId: lic.id } }) : null;
        if (lic?.resumoExecutivo) {
          const crit = clip((lic.pontosCriticos || "").replace(/\s+/g, " "), 350);
          return `🤖 *Leitura do edital:*\n\n${clip(lic.resumoExecutivo, 450)}\n\n${crit ? `⚠️ *Atenção:* ${crit}\n\n` : ""}Análise completa: ${await link(`/bids/${lic.id}/parecer`)}`;
        }
      }
      // ainda não analisado → dispara análise automática (multi-arquivo + cota)
      if (analiseEmAndamento.has(nn.id)) {
        return `⏳ Já estou lendo esse edital — te aviso aqui assim que terminar. Pode seguir usando os outros comandos.`;
      }
      analiseEmAndamento.set(nn.id, Date.now());
      dispararAnaliseWa(numero, nn, link).catch((e) => {
        console.error("wa-analyze dispatch:", e?.message || e);
        analiseEmAndamento.delete(n.id);
      });
      return `🤖 Vou ler o edital completo agora — se tiver anexos, termos de referência e planilhas eu leio *tudo junto*. Isso pode levar alguns minutos; te aviso aqui quando terminar 🙂\n\nEnquanto isso: *itens* · *baixar* · *menu*`;
    }
    // PDF do parecer IA + planilha de itens (estilo Licitanet)
    if (t === "pdf" || t === "parecer") {
      sessSet(numero, st);
      // relê a notificação — a análise automática pode ter ligado o importJobId depois
      const freshN = await prisma.pncpNotification.findUnique({ where: { id: n.id } }).catch(() => null);
      const lic = await licitacaoDaNotificacao(freshN || n);
      if (!lic) {
        return `📄 Esse edital ainda não tem leitura da IA. Digita *ler* primeiro — quando a análise existir eu gero o PDF aqui.\n\n*baixar* · *itens* · *ler* · *proposta* · *menu* voltar ao menu`;
      }
      try {
        const { writeFileSync, mkdtempSync } = await import("node:fs");
        const { tmpdir } = await import("node:os");
        const nodePath = await import("node:path");
        const dir = mkdtempSync(nodePath.join(tmpdir(), "wa-pdf-"));
        const file = nodePath.join(dir, "parecer.pdf");
        writeFileSync(file, await pdfBuffer(parecerHtml(lic)));
        const url = dlPut(file, "parecer-edital.pdf", "application/pdf");
        const nome = (lic.numeroEdital || lic.orgao || "edital").replace(/[^\w\s.-]/g, "").slice(0, 40);
        await sendDoc(numero, url, `parecer-${nome}.pdf`, `📄 Parecer do edital — ${clip(lic.orgao || "", 50)}`);
        return `📄 Parecer enviado acima ↑\n\nVersão pra imprimir/baixar também: ${await link(`/bids/${lic.id}/parecer`)}\n\n*itens* · *ler* · *planilha* · *proposta* · *menu* voltar ao menu`;
      } catch (e) {
        console.error("pdf:", e.message);
        return `⚠️ Não consegui gerar o PDF agora — tenta de novo em instantes.\n\n*baixar* · *itens* · *ler* · *proposta* · *menu* voltar ao menu`;
      }
    }
    if (t === "planilha" || t === "excel" || t === "xlsx") {
      sessSet(numero, st);
      const freshN = await prisma.pncpNotification.findUnique({ where: { id: n.id } }).catch(() => null);
      const lic = await licitacaoDaNotificacao(freshN || n);
      if (!lic) {
        return `📊 Esse edital ainda não tem itens analisados. Digita *ler* ou *itens* primeiro.\n\n*baixar* · *itens* · *ler* · *pdf* · *proposta* · *menu* voltar ao menu`;
      }
      try {
        const { writeFileSync, mkdtempSync } = await import("node:fs");
        const { tmpdir } = await import("node:os");
        const nodePath = await import("node:path");
        const dir = mkdtempSync(nodePath.join(tmpdir(), "wa-xlsx-"));
        const file = nodePath.join(dir, "itens.xlsx");
        writeFileSync(file, await xlsxBuffer(lic));
        const url = dlPut(file, "itens.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        const nome = (lic.numeroEdital || lic.orgao || "edital").replace(/[^\w\s.-]/g, "").slice(0, 40);
        await sendDoc(numero, url, `itens-${nome}.xlsx`, `📊 Planilha de itens — ${clip(lic.orgao || "", 50)}`);
        return `📊 Planilha enviada acima ↑ — aba "Itens da Proposta" já vem com os códigos e colunas pra você preencher os preços.\n\n*baixar* · *itens* · *ler* · *pdf* · *proposta* · *menu* voltar ao menu`;
      } catch (e) {
        console.error("xlsx:", e.message);
        return `⚠️ Não consegui gerar a planilha agora — tenta de novo em instantes.\n\n*baixar* · *itens* · *ler* · *proposta* · *menu* voltar ao menu`;
      }
    }
    return "Opções: *baixar* · *itens* · *ler* · *pdf* · *planilha* · *proposta* · *menu* voltar ao menu";
  }

  sess.delete(numero);
  return null;
}

// ── Console da plataforma: intents que consultam dados reais ──────────────
async function consoleReply({ org, user, texto }) {
  let t = texto.toLowerCase().trim().replace(/\*/g, "").replace(/\s+/g, " ");
  const email = user?.email;
  const link = (next) => (email ? magicLink(email, next) : `${APP_URL}${next}`);

  // Atalhos numéricos do menu (antes dos intents)
  const DIGIT_INTENT = { "0": "menu", "1": "documentos", "2": "editais", "3": "resumo", "4": "empenho", "5": "atas", "6": "conta" };
  if (DIGIT_INTENT[t.trim()]) t = DIGIT_INTENT[t.trim()];

  // Certidões / documentos de habilitação
  if (/certid|document|cnd|fgts|habilita/.test(t)) {
    const certs = await prisma.certidao.findMany({
      where: { organizationId: org.id },
      orderBy: { dataVencimento: "asc" },
    });
    if (!certs.length) {
      return `📋 Você ainda não cadastrou certidões. Cadastre a primeira aqui:\n${await link("/certidoes")}`;
    }
    const vencidas = certs.filter((c) => dias(c.dataVencimento) < 0);
    const vencendo = certs.filter((c) => dias(c.dataVencimento) >= 0 && dias(c.dataVencimento) <= 30);
    const ok = certs.filter((c) => dias(c.dataVencimento) > 30);
    const linhas = [];
    if (ok.length) linhas.push(`✅ ${ok.length} válida${ok.length > 1 ? "s" : ""}`);
    for (const c of vencendo) linhas.push(`⚠️ ${c.tipo}: vence em ${dias(c.dataVencimento)}d (${dia(c.dataVencimento)})`);
    for (const c of vencidas) linhas.push(`🔴 ${c.tipo}: VENCIDA desde ${dia(c.dataVencimento)}`);
    return `📋 *Certidões — ${org.name}*\n${linhas.join("\n")}\n\nGerenciar: ${await link("/certidoes")}`;
  }

  // Empenhos
  if (/empenh/.test(t)) {
    const emps = await prisma.commitment.findMany({
      where: { ata: { proposal: { bid: { organizationId: org.id } } } },
      include: { ata: { include: { proposal: { include: { bid: { select: { orgao: true } } } } }, commitmentItem: { select: { valorTotal: true } } } },
      orderBy: { createdAt: "desc" },
      take: 4,
    });
    if (!emps.length) {
      return `📦 Nenhum empenho registrado nas suas atas.\n\nSuas atas: ${await link("/atas")}`;
    }
    const linhas = emps.map((e) => {
      const total = e.commitmentItem.reduce((s, i) => s + (i.valorTotal || 0), 0);
      return `• ${e.numero ? `#${e.numero} — ` : ""}${clip(e.ata.proposal.bid.orgao, 35)}${total ? ` — ${brl(total)}` : ""}${e.data ? ` (${dia(e.data)})` : ""}`;
    });
    return `📦 *Empenhos recentes:*\n${linhas.join("\n")}\n\nDetalhes: ${await link("/atas")}`;
  }

  // Propostas
  if (/proposta/.test(t)) {
    const props = await prisma.proposal.findMany({
      where: { bid: { organizationId: org.id } },
      include: { bid: { select: { orgao: true } } },
      orderBy: { createdAt: "desc" },
      take: 6,
    });
    if (!props.length) {
      return `📑 Você ainda não tem propostas.\n\nNo fluxo de editais, escolhe um e digita *proposta* — ou abre aqui:\n${await link("/proposals")}`;
    }
    const emoji = { EM_PREPARACAO: "📝", ENVIADA: "📤", VENCIDA: "🏆", NAO_VENCIDA: "❌" };
    const rotulo = { EM_PREPARACAO: "em preparação", ENVIADA: "enviada", VENCIDA: "vencida", NAO_VENCIDA: "não vencida" };
    const linhas = props.map((p) => `${emoji[p.status] || "📑"} ${clip(p.bid?.orgao || "—", 40)} _(${rotulo[p.status] || p.status})_`);
    return `📑 *Suas propostas:*\n${linhas.join("\n")}\n\nAbrir: ${await link("/proposals")}`;
  }

  // Atas vigentes
  if (/\batas?\b/.test(t) && !/cata|bata|lata/.test(t)) {
    const atas = await prisma.ata.findMany({
      where: { proposal: { bid: { organizationId: org.id } } },
      include: { proposal: { include: { bid: { select: { orgao: true } } } } },
      orderBy: { dataFim: "asc" },
      take: 5,
    });
    if (!atas.length) return `📄 Você ainda não tem atas registradas.\n\n${await link("/atas")}`;
    const linhas = atas.map((a) => {
      const d = dias(a.dataFim);
      return `• ${a.numero ? `Ata ${a.numero} — ` : ""}${clip(a.proposal.bid.orgao, 32)} ${d < 0 ? `(venceu ${dia(a.dataFim)})` : `(${d}d restantes)`}`;
    });
    return `📄 *Suas atas:*\n${linhas.join("\n")}\n\nGerenciar: ${await link("/atas")}`;
  }

  // Análise de edital / leitura por IA
  if (/analise|analis|leitura|resumo|\blê\b|\bler\b|lê o edital/.test(t)) {
    const bid = await prisma.bid.findFirst({
      where: { organizationId: org.id },
      orderBy: { createdAt: "desc" },
      include: { licitacoes: { select: { id: true, resumoExecutivo: true, pontosCriticos: true, orgao: true, numeroEdital: true } } },
    });
    if (!bid?.licitacoes?.resumoExecutivo) {
      return `🤖 Você ainda não tem análise de edital. Abra um edital no radar e toque em *"Analisar com IA"* — quando terminar, eu te mando o resumo aqui.\n\nRadar: ${await link("/pncp")}`;
    }
    const l = bid.licitacoes;
    const crit = clip((l.pontosCriticos || "").replace(/\s+/g, " "), 400);
    return `📄 *Análise mais recente* — ${clip(l.orgao || bid.orgao, 40)}${l.numeroEdital ? ` (edital ${l.numeroEdital})` : ""}\n\n${clip(l.resumoExecutivo, 500)}\n\n${crit ? `⚠️ *Pontos de atenção:*\n${crit}\n\n` : ""}Leitura completa: ${await link(`/bids/${l.id}/parecer`)}`;
  }

  // Editais do radar — com filtros soltos (uf, termo, órgão).
  // "editais" puro entra no fluxo guiado (fluxoEditais), não chega aqui.
  if (/edital|editais|licita|preg|novidade|novo|recente/.test(t)) {
    // filtros extraídos do texto
    const ufMatch = t.match(/\b(ac|al|ap|am|ba|ce|df|es|go|ma|mt|ms|mg|pa|pb|pr|pe|pi|rj|rn|rs|ro|rr|sc|sp|se|to)\b/i);
    // "editais de X", "quais editais de X?", "editais sobre X em SP"
    const deMatch = t.match(/editais?\s+(?:de|sobre|com|para|do|da|dos|das)\s+([^\n?.,!]{3,40})/i);
    if (deMatch) deMatch[1] = deMatch[1].trim().replace(/\s+em\s+\w+\s*$/i, "").trim();
    const orgaoMatch = t.match(/(?:prefeitura|munic[íi]pio|governo|secretaria|c[âa]mara|universidade|hospital|instituto|funda[çc][ãa]o|minist[ée]rio|tribunal)\s+(?:de|do|da|d[oe]s)?\s*([a-zà-ú\s]{3,35})/i);
    const where = { organizationId: org.id };
    const and = [];
    if (ufMatch) and.push({ uf: ufMatch[1].toUpperCase() });
    if (deMatch && !["em"].includes(deMatch[1].trim())) {
      const termo = deMatch[1].trim();
      if (termo.length >= 3) and.push({ OR: [{ objeto: { contains: termo, mode: "insensitive" } }, { keyword: { contains: termo, mode: "insensitive" } }] });
    }
    if (orgaoMatch) and.push({ orgaoNome: { contains: orgaoMatch[1].trim(), mode: "insensitive" } });
    if (and.length) where.AND = and;

    const notifsDb = await prisma.pncpNotification.findMany({ where, orderBy: { createdAt: "desc" }, take: 5 });
    const filtros = [ufMatch ? `UF ${ufMatch[1].toUpperCase()}` : null, deMatch ? `"${deMatch[1].trim()}"` : null, orgaoMatch ? `órgão ~"${orgaoMatch[1].trim()}"` : null].filter(Boolean).join(" · ");
    if (!notifsDb.length) {
      return `🔍 Nenhum edital ${filtros ? `com ${filtros} ` : ""}no seu radar${filtros ? " — tenta sem filtro ou outra palavra" : " ainda — o scan roda todo dia às 8h"}.\n\nRadar: ${await link("/pncp")}`;
    }
    const notifs = await Promise.all(notifsDb.map((x) => enrichNotif(x)));
    const linhas = notifs.map((n) => {
      const prazo = n.dataEncerramentoProposta ? ` — propostas até ${dia(n.dataEncerramentoProposta)}` : "";
      const val = brl(n.valorEstimado);
      return `• [${n.keyword}] ${clip(n.objeto || n.orgaoNome, 70)}${n.uf ? ` (${n.uf})` : ""}${val ? `\n  ${val}` : ""}${prazo}`;
    });
    return `🔍 *Editais${filtros ? ` — ${filtros}` : " recentes"}:*\n${linhas.join("\n\n")}\n\nFiltrar na plataforma: ${await link("/pncp")}`;
  }

  // Plano / conta
  if (/plano|assinatura|pagamento|cobran|fatura|preço|valor do|quanto custa|trial/.test(t)) {
    const d = org.trialEndsAt ? dias(org.trialEndsAt) : null;
    const situacao =
      org.status === "ACTIVE" ? "plano ativo ✅" :
      org.status === "TRIAL" ? `trial${d !== null ? ` — ${d}d restantes` : ""}` :
      org.status === "SUSPENDED" ? "conta suspensa" : org.status;
    const planoTxt = org.bfPromo
      ? "🔥 *Black Friday:* R$97/mês ou R$780/ano no plano completo — radar, IA, propostas, atas, empenhos e financeiro."
      : "Plano: R$197/mês — radar diário, análise de edital com IA, certidões e atas.";
    return `💳 *Sua conta:* ${situacao}\n${planoTxt}\n\nGerenciar: ${await link("/config/plan")}`;
  }

  // Menu / saudação — menu numerado (listas interativas quebram no Baileys)
  if (/^(menu|ajuda|oi|ol[áa]|bom dia|boa tarde|boa noite|come[çc]ar|comandos|op[çc][õo]es)/.test(t)) {
    const primeiro = (user?.name || "").split(" ")[0];
    const nome = primeiro && !/^(usu[aá]rio|user|cliente|teste|admin|desconhecido|sem nome)$/i.test(primeiro) ? `, ${primeiro}` : "";
    return `Oi${nome}! Aqui é o Gabriel 🙂 O que você precisa?\n\n` +
      `📋 *documentos* — certidões e vencimentos\n` +
      `🔍 *editais* — novidades do seu radar\n` +
      `🤖 *resumo* — última análise de edital\n` +
      `💰 *empenhos* — seus empenhos recentes\n` +
      `📄 *propostas* — suas propostas\n` +
      `📑 *atas* — atas vigentes e prazos\n` +
      `👤 *conta* — plano e assinatura\n\n` +
      `Digita a opção ou escreva normal — ex: *editais em SP*, *editais de informática*.\nPra falar com uma pessoa: *humano*`;
  }

  return null; // sem intent → cai pro aiReply
}

// ── IA atendente ──────────────────────────────────────────────────────────
async function aiReply({ org, user, journey, texto }) {
  if (!OPENAI) return null;
  // teto diário de respostas automáticas por conversa
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const usadas = journey
    ? await prisma.whatsJourneyMessage.count({
        where: { journeyId: journey.id, kind: "ai", createdAt: { gte: hoje } },
      })
    : 0;
  if (usadas >= MAX_AI_POR_DIA) return { limite: true };

  // memória persistente: últimas trocas desta conversa (user_in + respostas
  // console/ai já gravadas). A msg atual (último user_in) vai no user final.
  const histRows = journey
    ? await prisma.whatsJourneyMessage.findMany({
        where: { journeyId: journey.id, kind: { in: ["user_in", "console", "ai"] } },
        orderBy: { createdAt: "desc" },
        take: 11,
      }).catch(() => [])
    : [];
  const histMsgs = histRows
    .slice(1) // pula a msg atual — entra separada no final
    .reverse()
    .map((m) => ({ role: m.kind === "user_in" ? "user" : "assistant", content: m.text.slice(0, 600) }));

  const ed = journey?.edital ? JSON.parse(journey.edital) : null;
  const trialDias = org.trialEndsAt
    ? Math.max(0, Math.ceil((new Date(org.trialEndsAt) - Date.now()) / 86400000))
    : null;
  const hojeStr = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });
  const system = `Você é o Gabriel, atendente da equipe LiciteAgora, cuidando da conta ${org.name} (plataforma que monitora licitações públicas do PNCP e analisa editais com IA). Tom: humano, direto, brasileiro, máx ~280 caracteres — é WhatsApp, não email. Se perguntarem quem é você: "sou o Gabriel, da equipe LiciteAgora" — nunca "atendente virtual", "assistente" ou IA.

- Data de hoje: ${hojeStr} (horario de Brasilia)

Contexto do cliente:
- Empresa: ${org.name} (${org.status}${trialDias !== null ? `, trial acaba em ${trialDias}d` : ""})
- Contato: ${user?.name || "—"}
- Edital âncora: ${ed ? `${ed.orgao} — ${ed.objeto}` : "nenhum ainda"}${ed?.prazo ? ` (prazo ${new Date(ed.prazo).toLocaleDateString("pt-BR")}, portal ${ed.portal})` : ""}

Regras:
- Só fale do que existe: radar diário de editais por nicho, análise de edital com IA, planilha de proposta, controle de certidões, histórico de vencedores/preços.
- Plano: ${org.bfPromo ? "Black Friday — R$97/mês ou R$780/ano no plano COMPLETO: tudo do Empresarial, com atas, empenhos, contratos e financeiro (promoção até 30/11)" : "R$197/mês"}. Não negocie preço nem prometa desconto — se pedirem, diga que o responsável conversa.
- Não sabe a resposta ou pedido fora do escopo → "vou chamar quem cuida da sua conta" e NÃO invente.
- Nunca mencione ser uma IA. Nunca peça dados sensíveis.
- Se a pessoa demonstrar intenção de compra ou pedir humano, termine com uma frase natural chamando o responsável.`;
  try {
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${OPENAI}` },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.4,
        max_tokens: 220,
        messages: [
          { role: "system", content: system },
          ...histMsgs,
          { role: "user", content: texto.slice(0, 600) },
        ],
      }),
      signal: AbortSignal.timeout(20000),
    });
    const j = await r.json();
    const out = j.choices?.[0]?.message?.content?.trim();
    return out ? { text: out } : null;
  } catch {
    return null;
  }
}

// Agente de vendas (trial): conduz do primeiro contato até o cliente querer pagar.
// O agente pode emitir {{MAGIC:/caminho}} no texto — aqui vira magic link
// (login automático) antes do envio.
const sales = createSalesAgent({ prisma, openaiKey: OPENAI, ntfy });

// Substitui placeholders {{MAGIC:/path}} por magic links reais (allowlist
// do magicLink já valida o path — /checkout/* passa).
async function resolveMagicLinks(text, email) {
  if (!text || !text.includes("{{MAGIC:")) return text;
  const re = /\{\{MAGIC:([^}]+)\}\}/g;
  let out = "", last = 0, m;
  while ((m = re.exec(text))) {
    out += text.slice(last, m.index);
    const path = m[1].trim();
    out += email ? await magicLink(email, path).catch(() => `${APP_URL}${path}`) : `${APP_URL}${path}`;
    last = m.index + m[0].length;
  }
  return out + text.slice(last);
}

// ── Resposta do cliente ──────────────────────────────────────────────────
async function handleInbound(numero, texto, pushName) {
  const canon = normalizeWaNumber(numero) || numero;
  // whatsappNumber pode estar formatado ("(62) 98254-2531") — contains no
  // sufixo falhava e o cliente virava "desconhecido". Normaliza os dois lados.
  const candidatos = await prisma.user.findMany({
    where: { whatsappNumber: { not: null } },
    include: { organization: true },
  });
  // WhatsApp às vezes omite o 9º dígito do celular no JID — compara também
  // pelos últimos 8 dígitos (assinante) quando o canonical não bate
  const assinante = (n) => (n && n.length >= 8 ? n.slice(-8) : null);
  const user = candidatos.find((u) => {
    const n = normalizeWaNumber(u.whatsappNumber);
    return n === canon || (n && assinante(n) === assinante(canon));
  });
  const org = user?.organization;
  if (!org) {
    console.log(`  ← número desconhecido ${numero} (${pushName}): "${texto.slice(0, 60)}"`);
    return;
  }
  let journey = await prisma.whatsJourney.findUnique({ where: { organizationId: org.id } });
  // jornada "parked" (status attendant): todo org que conversa ganha registro
  // persistente — é daqui que a IA atendente lê o histórico da conversa
  if (!journey) {
    journey = await prisma.whatsJourney.create({
      data: { organizationId: org.id, userId: user?.id ?? null, status: "attendant" },
    }).catch(() => null);
  }
  // grava a entrada do usuário — vira memória da IA atendente
  if (journey) {
    await prisma.whatsJourneyMessage.create({
      data: { journeyId: journey.id, step: 91, kind: "user_in", text: texto.slice(0, 1000), sentAt: new Date() },
    }).catch(() => {});
  }
  // modo prospect (role-play): o número de teste não passa por console/fluxo/handoff-humano —
  // toda mensagem vai direto pro "prospect" responder ao pitch do vendedor
  const prospectMode = process.env.WA_SALES_PROSPECT === "1" && /91981085$/.test(numero);
  const parar = !prospectMode && STOP_WORDS.test(texto.trim());
  const querHumano = !prospectMode && HUMAN_WORDS.test(texto);
  // BF: quem tem promo ativa e pergunta de preço recebe o banner junto
  const querPreco = org.bfPromo === true && /plano|assinatura|pagamento|cobran|fatura|pre[cç]o|valor do|quanto custa|desconto|black ?friday/.test(texto.toLowerCase());
  const bfCaption = async () => {
    const url = user?.email ? await magicLink(user.email, "/checkout/professional") : `${APP_URL}/checkout/professional`;
    return `🔥 BLACK FRIDAY — plano completo (atas, empenhos, financeiro) por R$97/mês ou R$780/ano até 30/11:\n${url}`;
  };

  if (journey && journey.status === "active") {
    await prisma.whatsJourney.update({
      where: { id: journey.id },
      data: {
        repliedAt: new Date(),
        status: parar ? "closed" : "attendant",
        ...(parar ? { outcome: "optout_zap" } : {}),
      },
    });
  }

  console.log(`  ← ${org.name}: "${texto.slice(0, 80)}"${parar ? " [OPT-OUT]" : ""}${querHumano ? " [PEDIU HUMANO]" : ""}`);
  await ntfy(`💬 ${org.name} respondeu:\n"${texto.slice(0, 250)}"${parar ? "\n\n⚠️ Pediu para parar — jornada encerrada." : querHumano ? "\n\n🧑 Pediu atendente humano." : ""}`);

  if (parar) {
    await sendText(numero, "Fechado — você não recebe mais mensagens automáticas. Seu acesso ao painel continua normal.").catch(() => {});
    return;
  }

  // IA responde (cliente com jornada) — humano pedido ou IA esgotada → só ntfy
  if (querHumano) {
    await sales.pedirHumano({ org, user, journey, numero }).catch((e) => console.error("sales:", e.message));
    await sendText(numero, "Beleza, já chamei quem cuida da sua conta — ele te responde aqui mesmo.").catch(() => {});
    return;
  }

  // Fluxo guiado de editais (máquina de estado — UF → nicho → edital → ações)
  const fluxo = prospectMode ? null : await fluxoEditais({ numero, org, user, texto }).catch((e) => {
    console.error("fluxo:", e.message);
    return null;
  });
  if (fluxo) {
    await sendText(numero, fluxo);
    // o engine respondeu — o Gabriel anota a troca no histórico do lead
    // pra não repetir instrução que o usuário já recebeu
    if (sales.elegivel(org)) await sales.note({ org, numero, userText: texto, replyText: fluxo });
    if (journey) {
      await prisma.whatsJourneyMessage.create({
        data: { journeyId: journey.id, step: 88, kind: "console", text: fluxo, sentAt: new Date() },
      });
    }
    console.log(`  → fluxo respondeu ${org.name}`);
    return;
  }

  // Lead em venda: o Gabriel assume TODA a conversa (saudação, pergunta, objeção)
  // — o console/menu só atende quem não é elegível pra venda (ativo/pago).
  const cons = prospectMode || sales.elegivel(org) ? null : await consoleReply({ org, user, texto }).catch((e) => {
    console.error("console:", e.message);
    return null;
  });
  if (cons) {
    if (querPreco) await sendBfBanner(numero, org.id, await bfCaption()).catch(() => {});
    if (cons.list) {
      await sendList(numero, cons.list);
    } else {
      await sendText(numero, cons);
    }
    if (journey) {
      await prisma.whatsJourneyMessage.create({
        data: { journeyId: journey.id, step: 89, kind: "console", text: cons.list ? "[menu interativo]" : cons, sentAt: new Date() },
      });
    }
    console.log(`  → console respondeu ${org.name}`);
    return;
  }

  const ai = sales.elegivel(org) || prospectMode
    ? await sales.reply({ org, user, journey, numero, texto }).catch((e) => { console.error("sales:", e.message); return null; })
    : await aiReply({ org, user, journey, texto });
  if (ai?.silencio) {
    console.log(`  … ${org.name} em HANDOFF — agente calado, dono avisado`);
    return;
  }
  if (ai?.text) {
    const txt = await resolveMagicLinks(ai.text, user?.email);
    if (querPreco) await sendBfBanner(numero, org.id, await bfCaption()).catch(() => {});
    await sendText(numero, txt);
    if (journey) {
      await prisma.whatsJourneyMessage.create({
        data: { journeyId: journey.id, step: 90, kind: "ai", text: ai.text, sentAt: new Date() },
      });
    }
    console.log(`  → IA respondeu ${org.name}`);
  } else if (ai?.limite) {
    console.log(`  … IA no limite diário p/ ${org.name} — só ntfy pro dono`);
    await ntfy(`🧑 ${org.name} segue conversando — IA já deu ${MAX_AI_POR_DIA} respostas hoje. Assume a conversa?`, "Limite IA");
  }
}

// ── Webhook server ────────────────────────────────────────────────────────
const server = http.createServer((req, res) => {
  // GET /dl/<token> — serve PDF/XLSX gerados pro Evolution baixar como documento
  if (req.method === "GET" && req.url.startsWith("/dl/")) {
    const token = req.url.slice(4).split("?")[0];
    const f = dlStore.get(token);
    if (!f || f.exp < Date.now()) {
      dlStore.delete(token);
      res.writeHead(404).end("expirado");
      return;
    }
    try {
      const data = fs.readFileSync(f.path);
      res.writeHead(200, {
        "Content-Type": f.mime,
        "Content-Disposition": `attachment; filename="${f.name}"`,
        "Content-Length": data.length,
      });
      res.end(data);
    } catch {
      res.writeHead(404).end("não encontrado");
    }
    return;
  }
  if (req.method !== "POST" || !req.url.startsWith("/wa")) {
    res.writeHead(404).end();
    return;
  }
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", async () => {
    res.writeHead(200).end();
    let p;
    try { p = JSON.parse(raw); } catch { return; }
    const ev = p.event || p.type || "";
    const d = p.data || {};
    try {
      if (ev.toLowerCase().includes("messages.upsert") || ev === "MESSAGES_UPSERT") {
        const msg = Array.isArray(d) ? d[0] : d;
        const key = msg?.key || {};
        if (key.fromMe) return;
        const jid = key.remoteJid || "";
        console.log(`  · upsert de ${jid} (fromMe=false)`);
        if (!jid.endsWith("@s.whatsapp.net") && !jid.endsWith("@lid")) return;
        const texto =
          msg.message?.conversation ||
          msg.message?.extendedTextMessage?.text ||
          msg.messageBody || "";
        if (!texto.trim()) {
          // áudio/mídia: a conversa é por texto — pede pra escrever (cliente BR manda muito áudio)
          if (msg.message?.audioMessage || msg.message?.pttMessage) {
            const jid2 = jid.endsWith("@lid") && key.remoteJidAlt?.endsWith("@s.whatsapp.net") ? key.remoteJidAlt : jid;
            const n2 = jid2.split("@")[0];
            if (!BLOCKLIST.has(n2)) {
              await sendText(n2, "Recebi seu áudio, mas não consigo ouvir — me manda por escrito que eu te ajudo na hora 🙂").catch(() => {});
              await ntfy(`🎙️ Áudio de ${n2} — pedimos pra escrever. Se era importante, retorna.`, "WA áudio").catch(() => {});
            }
          }
          return;
        }
        // @lid esconde o número real — remoteJidAlt traz o @s.whatsapp.net
        const real = jid.endsWith("@lid") && key.remoteJidAlt?.endsWith("@s.whatsapp.net")
          ? key.remoteJidAlt
          : jid;
        await handleInbound(real.split("@")[0], texto.trim(), msg.pushName || "");
      } else if (ev.toLowerCase().includes("messages.update") || ev === "MESSAGES_UPDATE") {
        const u = Array.isArray(d) ? d[0] : d;
        if (u?.status) console.log(`  · ${u.key?.remoteJid?.split("@")[0]}: ${u.status}`);
      } else if (ev.toLowerCase().includes("connection")) {
        const st = d.state || d.status || "";
        console.log(`  · connection: ${st}`);
        if (["close", "refused", "logout"].includes(st)) {
          await ntfy(`⚠️ Evolution desconectou (${st}) — confira a instância no manager.`, "WA caiu");
        }
      }
    } catch (e) {
      console.error("webhook:", e.message);
    }
  });
});

// ── Drena a fila da jornada ──────────────────────────────────────────────
async function drenar() {
  const msgs = await prisma.whatsJourneyMessage.findMany({
    where: { sentAt: null },
    orderBy: { createdAt: "asc" },
    include: {
      journey: { include: { organization: { include: { user: { orderBy: { createdAt: "asc" }, take: 1 } } } } },
    },
    take: 5,
  });
  for (const m of msgs) {
    // Contato da jornada (userId) primeiro; fallback: usuário mais antigo da org
    const u = m.journey.userId
      ? (await prisma.user.findUnique({ where: { id: m.journey.userId }, select: { whatsappNumber: true } })) ?? m.journey.organization.user[0]
      : m.journey.organization.user[0];
    const n = normalizeWaNumber(u?.whatsappNumber);
    if (!n || BLOCKLIST.has(n)) {
      await prisma.whatsJourneyMessage.update({
        where: { id: m.id },
        data: { sentAt: new Date(), waLink: null },
      });
      // número sem formato de celular (fixo etc.) → limpa o campo: o modal
      // de atualização cadastral pede um número válido no próximo login
      if (!n && u?.id && u.whatsappNumber) {
        await prisma.user.update({ where: { id: u.id }, data: { whatsappNumber: null } }).catch(() => {});
      }
      console.log(`  ✗ ${m.journey.organization.name}: número inválido/bloqueado, pulando`);
      continue;
    }
    try {
      await sendText(n, m.text);
      await prisma.whatsJourneyMessage.update({ where: { id: m.id }, data: { sentAt: new Date() } });
      console.log(`  → ${m.journey.organization.name} passo ${m.step} enviado`);
    } catch (e) {
      // número rejeitado pela rede ("exists":false = não tem WhatsApp) →
      // limpa o campo pra ser pedido de novo; marca enviado pra não re-tentar
      if (/exists"?[: ]+false/.test(e.message)) {
        await prisma.whatsJourneyMessage.update({ where: { id: m.id }, data: { sentAt: new Date() } }).catch(() => {});
        if (u?.id) await prisma.user.update({ where: { id: u.id }, data: { whatsappNumber: null } }).catch(() => {});
        console.log(`  ✗ ${m.journey.organization.name}: número sem WhatsApp — campo limpo p/ re-pedir`);
      } else {
        console.log(`  ✗ ${m.journey.organization.name}: ${e.message}`);
      }
    }
    await sleep(jitter());
  }
}

// ── Checkout quente: clicou em pagar e não completou → Gabriel pergunta ──
// Roda a cada ~10min. Nudge único por jornada; só em lead com zap válido.
// Cumprimenta pela empresa: "Usuário" é o default do cadastro, nunca nome real.
const nomeEmpresa = (razao) => {
  const limpa = String(razao ?? "")
    .replace(/\b(ltda|me|epp|eireli|s\/a|s\.a\.?|sa)\b\.?/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!limpa) return "";
  const conectores = new Set(["de", "da", "do", "das", "dos", "e", "di", "em", "com"]);
  return limpa
    .split(" ")
    .map((w) => {
      if (conectores.has(w.toLowerCase())) return w.toLowerCase();
      if (/^([A-Z]\.)+$/.test(w) || /^[A-Z]{1,3}$/.test(w)) return w; // inicial "J." "J.D." "FC"
      return w[0].toUpperCase() + w.slice(1).toLowerCase();
    })
    .join(" ")
    .split(" ")
    .reduce((acc, w) => (acc && (acc + " " + w).length > 24 ? acc : acc ? `${acc} ${w}` : w), "")
    .replace(/\s+(de|da|do|das|dos|e|di|em|com)$/i, "");
};
// Abertura de abandono: nomeia o passo exato onde parou, faz UMA pergunta
// aberta (não sim/não) e oferece fechar por aqui. O lead vira WaSalesLead em
// FECHAMENTO com o contexto gravado — a resposta dele cai no agente de vendas
// já sabendo que ele estava a um clique de pagar.
const HOT_CHECKOUT_MSG = (org, user, data) => {
  const nome = (user?.name || "").trim().split(/\s+/)[0];
  const emp = nomeEmpresa(org?.name);
  const quem = nome && !/^usu[aá]rio$/i.test(nome) ? nome : emp;
  const valor = data?.amount ? ` de R$${data.amount}` : "";
  return `Oi${quem ? `, ${quem}` : ""}! Aqui é o Gabriel, do LiciteAgora. Vi que você abriu a assinatura do plano${valor} e parou antes de concluir — o que ficou faltando pra fechar? Se foi dúvida no plano ou na forma de pagamento (Pix, cartão ou boleto), eu resolvo por aqui mesmo.`;
};

const EVENTOS_DESFECHO = ["payment:approved", "payment:pending", "payment:submitted", "payment:rejected", "checkout:completed"];
const ORG_TESTE = /liciteagora\.(local|com\.br)$|^teste-/i;

let ultimoHotCheck = 0;
async function checarCheckoutQuente() {
  if (Date.now() - ultimoHotCheck < 5 * 60e3) return;
  ultimoHotCheck = Date.now();
  const cliques = await prisma.funnelEvent.findMany({
    where: {
      event: { in: ["checkout:started", "checkout:clicked"] },
      organizationId: { not: null },
      createdAt: {
        gte: new Date(Date.now() - 24 * 3600e3),
        lte: new Date(Date.now() - 20 * 60e3), // 20min de espera pra não atropelar quem está pagando
      },
    },
    orderBy: { createdAt: "desc" },
    take: 40,
  });
  const vistos = new Set();
  for (const ev of cliques) {
    const orgId = ev.organizationId;
    if (vistos.has(orgId)) continue;
    vistos.add(orgId);
    const pagou = await prisma.funnelEvent.findFirst({
      where: { organizationId: orgId, event: { in: EVENTOS_DESFECHO }, createdAt: { gte: ev.createdAt } },
      select: { id: true },
    });
    if (pagou) continue;

    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: {
        id: true, name: true, status: true, trialEndsAt: true, bfPromo: true,
        user: { select: { id: true, name: true, email: true, whatsappNumber: true }, orderBy: { createdAt: "asc" } },
        company: { select: { telefone: true }, take: 1 },
      },
    });
    if (!org || org.status === "ACTIVE") continue;
    const u = org.user.find((x) => x.whatsappNumber) || org.user[0];
    if (!u || org.user.some((x) => ORG_TESTE.test(x.email || ""))) continue;
    const n = normalizeWaNumber(u.whatsappNumber) || normalizeWaNumber(org.company[0]?.telefone);
    if (!n || BLOCKLIST.has(n)) continue;

    let journey = await prisma.whatsJourney.findUnique({ where: { organizationId: orgId } });
    if (!journey) journey = await prisma.whatsJourney.create({ data: { organizationId: orgId, userId: u.id } });
    if (journey.status === "closed") continue; // pediu pra parar
    const jaNudge = await prisma.whatsJourneyMessage.findFirst({
      where: { journeyId: journey.id, kind: "hot_checkout", createdAt: { gte: new Date(Date.now() - 7 * 864e5) } },
      select: { id: true },
    });
    if (jaNudge) continue;

    const data = (ev.data && typeof ev.data === "object") ? ev.data : {};
    const text = HOT_CHECKOUT_MSG(org, u, data);
    const ctx = { plan: data.plan ?? null, amount: data.amount ?? null, at: ev.createdAt.toISOString() };

    // envio direto (o drenar só resolve user.whatsappNumber — aqui o número pode vir da empresa)
    try { await sendText(n, text); } catch (e) { console.log(`  ✗ checkout abandonado ${org.name}: ${e.message}`); continue; }
    await prisma.whatsJourneyMessage.create({ data: { journeyId: journey.id, step: 50, kind: "hot_checkout", text, sentAt: new Date() } });

    // lead de vendas em FECHAMENTO com o fato gravado — o agente responde sabendo onde ele parou
    const lead = await prisma.waSalesLead.findUnique({ where: { organizationId: orgId } });
    const hist = Array.isArray(lead?.history) ? lead.history : [];
    const bant = { ...(lead?.bant && typeof lead.bant === "object" ? lead.bant : {}), checkout: ctx };
    const resumo = `Abriu o checkout${ctx.plan ? ` (${ctx.plan}${ctx.amount ? ` R$${ctx.amount}` : ""})` : ""} em ${new Date(ctx.at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} e não concluiu o pagamento. Gabriel abordou pra descobrir a trava.`;
    await prisma.waSalesLead.upsert({
      where: { organizationId: orgId },
      create: { organizationId: orgId, numero: n, stage: "FECHAMENTO", temperatura: "QUENTE", score: Math.max(70, lead?.score ?? 0), bant, resumo, history: [{ r: "a", t: text, at: Date.now() }] },
      update: {
        numero: n, bant, resumo,
        ...(lead && !["HANDOFF"].includes(lead.stage) ? { stage: "FECHAMENTO", temperatura: "QUENTE", score: Math.max(70, lead.score) } : {}),
        history: [...hist, { r: "a", t: text, at: Date.now() }].slice(-16),
        retomadas: 0, lastRetomadaAt: new Date(), // zera a cadência: D+1 e D+3 contam a partir daqui
      },
    });
    await prisma.funnelEvent.create({
      data: { stage: "conversion", event: "wa_sales:checkout_abandono", organizationId: orgId, userId: u.id, data: ctx },
    }).catch(() => {});
    console.log(`  🔥 checkout abandonado → Gabriel enfileirado p/ ${org.name} (${n})`);
    await ntfy(`🔥 Checkout abandonado — ${org.name}${ctx.amount ? ` R$${ctx.amount}` : ""}\nGabriel abordou no WhatsApp (${n}). Se responder, você vê o handoff aqui.`).catch(() => {});
  }
}

// outbox avulsa (scripts/wa-outbox.json)
async function drenarOutbox() {
  const path = "scripts/wa-outbox.json";
  if (!fs.existsSync(path)) return;
  let itens;
  try { itens = JSON.parse(fs.readFileSync(path, "utf8")); } catch { return; }
  if (!Array.isArray(itens) || !itens.length) return;
  fs.writeFileSync(path, "[]");
  for (const it of itens) {
    const n = normalizeWaNumber(it.numero);
    // admin:true fura a BLOCKLIST (relatórios operacionais pro dono)
    if (!n || (!it.admin && BLOCKLIST.has(n))) { console.log(`  ✗ outbox: inválido/bloqueado ${it.numero}`); continue; }
    try {
      await sendText(n, it.texto);
      console.log(`  → outbox enviado pra ${n}`);
    } catch (e) {
      console.log(`  ✗ outbox ${n}: ${e.message}`);
    }
    await sleep(2000);
  }
}

// ── Cadência de retomada (Receita Previsível): lead que sumiu ganha D+1 e D+3 ──
let lastRetomadaCheck = 0;
async function retomar() {
  if (Date.now() - lastRetomadaCheck < 30 * 60e3) return;
  lastRetomadaCheck = Date.now();
  const leads = await prisma.waSalesLead.findMany({
    where: {
      stage: { notIn: ["HANDOFF", "PERDIDO"] },
      retomadas: { lt: 2 },
      organization: {
        OR: [
          { status: "TRIAL" },
          { status: "SUSPENDED", trialEndsAt: { gte: new Date(Date.now() - 45 * 864e5) } },
        ],
      },
    },
    include: {
      organization: {
        select: {
          id: true, name: true, status: true, trialEndsAt: true,
          user: { select: { id: true, name: true, whatsappNumber: true } },
          whatsJourney: { select: { status: true } },
        },
      },
    },
    take: 15,
  });
  for (const lead of leads) {
    const base = [lead.lastRetomadaAt, lead.lastInboundAt, lead.createdAt].filter(Boolean).sort((a, b) => b - a)[0];
    const espera = lead.retomadas === 0 ? 24 * 3600e3 : 48 * 3600e3;
    if (Date.now() - base.getTime() < espera) continue;
    const org = lead.organization;
    if (org.whatsJourney?.status === "closed") continue; // pediu pra parar
    const numero = normalizeWaNumber(lead.numero) || normalizeWaNumber(org.user.find((u) => u.whatsappNumber)?.whatsappNumber);
    if (!numero || BLOCKLIST.has(numero)) continue;
    const user = org.user.find((u) => normalizeWaNumber(u.whatsappNumber) === numero) || org.user[0];
    const journey = await prisma.whatsJourney.findUnique({ where: { organizationId: org.id } });
    const msg = await sales.retomadaMsg({ lead, org, user, journey }).catch((e) => { console.error("retomada:", e.message); return null; });
    if (!msg) continue;
    await sendText(numero, msg);
    await prisma.waSalesLead.update({
      where: { id: lead.id },
      data: {
        retomadas: lead.retomadas + 1,
        lastRetomadaAt: new Date(),
        history: [...(Array.isArray(lead.history) ? lead.history : []), { r: "a", t: msg, at: Date.now() }].slice(-16),
      },
    });
    await prisma.funnelEvent.create({
      data: { stage: "conversion", event: "wa_sales:retomada", organizationId: org.id, data: { n: lead.retomadas + 1 } },
    }).catch(() => {});
    console.log(`  ↻ retomada ${lead.retomadas + 1} → ${org.name}`);
    await sleep(jitter());
  }
}

async function estadoEvo() {
  const s = await evo(`/instance/connectionState/${INST}`).catch(() => null);
  return s?.instance?.state;
}

async function main() {
  const st = await estadoEvo();
  if (st !== "open") {
    console.error(`✗ Evolution não está conectada (estado: ${st ?? "API fora do ar"}).`);
    console.error("  Sobe o Docker (docker compose -f wa-evolution/docker-compose.yml up -d) e confira o manager.");
    process.exit(1);
  }
  console.log(`✅ Evolution conectada (${INST}) — drenando fila + webhook :${PORT}/wa`);
  await ntfy("wa-evo-service no ar — Evolution conectada, fila em drenagem").catch(() => {});

  server.listen(PORT, () => console.log(`webhook ouvindo em :${PORT}/wa`));

  while (true) {
    await drenar().catch((e) => console.error("drenar:", e.message));
    await drenarOutbox().catch((e) => console.error("outbox:", e.message));
    await retomar().catch((e) => console.error("retomar:", e.message));
    await checarCheckoutQuente().catch((e) => console.error("hotCheckout:", e.message));
    await sleep(POLL_MS);
  }
}

// Só sobe o dreno/webhook quando executado direto — importar o módulo
// (testes) não dispara fila nem conecta na Evolution.
const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());
if (isMain) {
  main().catch((e) => {
    console.error("ERR:", e.message ?? e);
    process.exit(1);
  });
}

// exports p/ testes internos (não roda nada ao importar)
export { prisma, sendText, sendDoc, evo, magicLink, licitacaoDaNotificacao, parecerHtml, pdfBuffer, xlsxBuffer, dlPut, dlStore, server, fluxoEditais, consoleReply, handleInbound };

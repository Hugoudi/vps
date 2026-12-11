/**
 * Validação local de emails via email-verify-api (SMTP real, porta 25).
 *
 * Uso:
 *   node scripts/validar-emails-local.cjs [data] [tier] [limite]
 *
 *   data   — YYYY-MM-DD (padrão: ontem, horário Brasil)
 *   tier   — "A" | "B" | "C" | "D" | "todos" (padrão: B)
 *   limite — máx emails a validar (padrão: 100)
 *
 * Requer o email-verify-api rodando:
 *   cd C:\Liciteagora\email-verify-api
 *   NODE_ENV=development PORT=3100 node src/server.js
 *
 * Marca em EmailOptOut:
 *   bounce       — mailbox_not_found / sem MX / sintaxe inválida
 *   catchall     — domínio aceita tudo (não confirma mailbox)
 *   disposable   — temp mail
 *   unverifiable — servidor recusa probe de mailbox (UOL/Terra/Hostinger):
 *                  valid=true mas mailbox_exists=unknown; bounceou 3/7 no lote
 *                  real. Suprimido pra proteger o bounce rate do Resend.
 *   Timeout (valid=false não-fatal) → não marca (Resend captura depois)
 */
// Optouts precisam ir pro banco de PRODUÇÃO — é ele que o envio consulta.
require("dotenv").config({ path: ".env.vercel-prod" });
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const VERIFY_URL = process.env.EMAIL_VERIFY_URL || "http://localhost:3100/api/v1/verify";
const BULK_LIMIT = 50;

// ── Scoring (mesma lógica de lib/lead-scoring/score.ts) ──────────────────────
function calculateScore(p) {
  const contratos = p.totalContratos ?? 0;
  const valor = p.valorTotal ?? 0;
  const ufs = p.ufsAtuacao ?? [];
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const volume = contratos === 0 ? 0 : contratos <= 3 ? 5 : contratos <= 10 ? 15 : contratos <= 30 ? 25 : 30;
  const valorPts = valor < 50_000 ? 0 : valor < 500_000 ? 8 : valor < 2_000_000 ? 15 : valor < 10_000_000 ? 22 : 25;
  let recencia = 0;
  if (p.ultimoContrato) {
    const dias = (Date.now() - new Date(p.ultimoContrato).getTime()) / 86400000;
    recencia = dias < 30 ? 20 : dias < 90 ? 15 : dias < 180 ? 10 : dias < 365 ? 5 : 0;
  }
  const frequencia = contratos < 1 ? 0 : contratos < 4 ? 5 : contratos < 10 ? 10 : 15;
  const diversidade = ufs.length >= 4 ? 10 : ufs.length >= 2 ? 5 : 0;
  const bonus = contratos >= 100 ? 5 : contratos >= 50 ? 3 : 0;
  const score = clamp(volume + valorPts + recencia + frequencia + diversidade + bonus, 0, 100);
  return score >= 75 ? "A" : score >= 50 ? "B" : score >= 25 ? "C" : "D";
}

function ontemBrasil() {
  const d = new Date(Date.now() - 3 * 3600_000 - 86400_000);
  return d.toISOString().slice(0, 10);
}

async function verifyBulk(emails) {
  const resp = await fetch(`${VERIFY_URL}/bulk`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ emails }),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`verify-api ${resp.status}: ${text.slice(0, 200)}`);
  }
  return (await resp.json()).results;
}

function classificar(r) {
  const c = r.checks ?? {};
  if (c.disposable) return { source: "disposable", reason: r.reason ?? "dominio descartavel" };
  if (c.catch_all) return { source: "catchall", reason: "dominio catch-all" };
  if (r.valid === false) {
    const fatal = c.syntax === false || c.mx_found === false || r.reason === "mailbox_not_found";
    if (fatal) return { source: "bounce", reason: r.reason ?? "invalido" };
    return null; // timeout/bloqueio de probe → Resend captura depois
  }
  // Servidor recusa probe de mailbox (UOL, Terra, Hostinger): valid=true mas
  // mailbox_exists=unknown → 3/7 bounces do último lote eram essa categoria.
  // Com lote diário limitado, prefere-se pular a arriscar bounce.
  if (c.mailbox_exists === "unknown") return { source: "unverifiable", reason: "smtp_unverifiable" };
  return null; // válido com mailbox confirmado
}

async function main() {
  const dataStr = process.argv[2] ?? ontemBrasil();
  const tierAlvo = (process.argv[3] ?? "B").toUpperCase();
  const limite = Math.max(1, parseInt(process.argv[4] ?? "100", 10));

  console.log(`Data: ${dataStr} | Tier: ${tierAlvo} | Limite: ${limite}`);
  console.log(`Verificador: ${VERIFY_URL}`);

  // health check
  const hc = await fetch(`${VERIFY_URL}?email=healthcheck@gmail.com`).then(r => r.ok).catch(() => false);
  if (!hc) {
    console.error("ERRO: email-verify-api não está respondendo. Suba com:");
    console.error("  cd C:\\Liciteagora\\email-verify-api && NODE_ENV=development PORT=3100 node src/server.js");
    process.exit(1);
  }

  const inicio = new Date(dataStr + "T00:00:00.000Z");
  const fim = new Date(dataStr + "T23:59:59.999Z");

  // 1. Emails do dia, agrupados por CNPJ
  const dia = await prisma.pncpContratoCache.findMany({
    where: {
      dataPublicacao: { gte: inicio, lte: fim },
      cnpjFornecedor: { not: null },
      OR: [{ emailFornecedor: { not: null } }, { pdfEmailExtraido: { not: null } }],
    },
    select: { cnpjFornecedor: true, emailFornecedor: true, pdfEmailExtraido: true },
  });
  console.log(`Homologações do dia com email: ${dia.length}`);

  // 2. Tier por CNPJ (histórico completo, mesmo critério do by-tier)
  const historico = await prisma.pncpContratoCache.findMany({
    where: { cnpjFornecedor: { not: null } },
    select: { cnpjFornecedor: true, valorGlobal: true, dataPublicacao: true, ufOrgao: true },
  });
  const grupos = new Map();
  for (const h of historico) {
    const c = h.cnpjFornecedor;
    if (!grupos.has(c)) grupos.set(c, { n: 0, valor: 0, ufs: new Set(), ultima: null });
    const g = grupos.get(c);
    g.n++; g.valor += h.valorGlobal ?? 0;
    if (h.dataPublicacao && (!g.ultima || h.dataPublicacao > g.ultima)) g.ultima = h.dataPublicacao;
    if (h.ufOrgao) g.ufs.add(h.ufOrgao);
  }
  const tierPorCnpj = new Map();
  for (const [c, g] of grupos) {
    tierPorCnpj.set(c, calculateScore({ totalContratos: g.n, valorTotal: g.valor, ultimoContrato: g.ultima, ufsAtuacao: [...g.ufs] }));
  }

  // 3. Filtra por tier e coleta emails únicos
  const emails = new Set();
  for (const r of dia) {
    if (tierAlvo !== "TODOS" && tierPorCnpj.get(r.cnpjFornecedor) !== tierAlvo) continue;
    for (const e of [r.emailFornecedor, r.pdfEmailExtraido]) {
      if (e && e.includes("@")) emails.add(e.trim().toLowerCase());
    }
  }
  console.log(`Emails únicos no tier ${tierAlvo}: ${emails.size}`);

  // 4. Remove já suprimidos
  const optouts = new Set(
    (await prisma.emailOptOut.findMany({ select: { email: true } })).map(o => o.email.toLowerCase())
  );
  const pendentes = [...emails].filter(e => !optouts.has(e)).slice(0, limite);
  console.log(`Pendentes (não suprimidos): ${pendentes.length} — validando...`);

  // 5. Valida em lotes de 50
  const stats = { validos: 0, bounce: 0, catchall: 0, disposable: 0, unverifiable: 0, unknown: 0, erros: 0 };
  const marcar = [];
  for (let i = 0; i < pendentes.length; i += BULK_LIMIT) {
    const lote = pendentes.slice(i, i + BULK_LIMIT);
    let results;
    try {
      results = await verifyBulk(lote);
    } catch (err) {
      console.error(`Lote ${i / BULK_LIMIT + 1} falhou: ${err.message}`);
      stats.erros += lote.length;
      continue;
    }
    for (const r of results) {
      const cls = classificar(r);
      if (!cls) {
        if (r.valid) stats.validos++; else stats.unknown++;
      } else {
        stats[cls.source]++;
        marcar.push({ email: r.email.toLowerCase(), source: cls.source, reason: cls.reason });
      }
    }
    console.log(`  ${Math.min(i + BULK_LIMIT, pendentes.length)}/${pendentes.length} processados...`);
  }

  // 6. Grava opt-outs
  for (const m of marcar) {
    await prisma.emailOptOut.upsert({
      where: { email: m.email },
      create: { email: m.email, source: m.source, reason: m.reason },
      update: {},
    });
  }

  console.log("\n===== RESULTADO =====");
  console.log(`Válidos:          ${stats.validos}`);
  console.log(`Bounce (suprim.): ${stats.bounce}`);
  console.log(`Catch-all:        ${stats.catchall}`);
  console.log(`Descartáveis:     ${stats.disposable}`);
  console.log(`Unverifiable:     ${stats.unverifiable}`);
  console.log(`Unknown/timeout:  ${stats.unknown}`);
  console.log(`Erros de API:     ${stats.erros}`);
  console.log(`Total suprimidos: ${marcar.length}`);
}

main()
  .catch(e => { console.error("ERRO:", e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());

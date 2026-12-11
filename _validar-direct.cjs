// Validador direto — usa lib/email-verifier in-process (sem a API HTTP)
require("dotenv").config({ path: ".env.vercel-prod" });
const { PrismaClient } = require("@prisma/client");
function calculateScore(p) {
  const contratos = p.totalContratos ?? 0;
  const valor = p.valorTotal ?? 0;
  const ufs = p.ufsAtuacao ?? [];
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const volume = contratos === 0 ? 0 : contratos <= 3 ? 5 : contratos <= 10 ? 15 : contratos <= 30 ? 25 : 30;
  const valorPts = valor < 50000 ? 0 : valor < 500000 ? 8 : valor < 2000000 ? 15 : valor < 10000000 ? 22 : 25;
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
const { verifyEmail } = require("./lib/email-verifier/verifyEmail.js");
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });

function classificar(r) {
  const c = r.checks ?? {};
  if (c.disposable) return { source: "disposable", reason: r.reason ?? "dominio descartavel" };
  if (c.catch_all) return { source: "catchall", reason: "dominio catch-all" };
  if (r.valid === false) {
    const fatal = c.syntax === false || c.mx_found === false || r.reason === "mailbox_not_found";
    if (fatal) return { source: "bounce", reason: r.reason ?? "invalido" };
    return null;
  }
  if (c.mailbox_exists === "unknown") return { source: "unverifiable", reason: "smtp_unverifiable" };
  return null;
}

function ontemBrasil() {
  const d = new Date(Date.now() - 3 * 3600 * 1000 - 24 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

async function main() {
  const dataStr = process.argv[2] ?? ontemBrasil();
  const tierAlvo = (process.argv[3] ?? "TODOS").toUpperCase();
  const limite = Math.max(1, parseInt(process.argv[4] ?? "200", 10));
  console.log(`Data: ${dataStr} | Tier: ${tierAlvo} | Limite: ${limite}`);

  const inicio = new Date(dataStr + "T00:00:00.000Z");
  const fim = new Date(dataStr + "T23:59:59.999Z");

  const dia = await prisma.pncpContratoCache.findMany({
    where: { dataPublicacao: { gte: inicio, lte: fim }, cnpjFornecedor: { not: null },
      OR: [{ emailFornecedor: { not: null } }, { pdfEmailExtraido: { not: null } }] },
    select: { cnpjFornecedor: true, emailFornecedor: true, pdfEmailExtraido: true },
  });
  console.log(`Homologações do dia com email: ${dia.length}`);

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

  const emails = new Set();
  for (const r of dia) {
    if (tierAlvo !== "TODOS" && tierPorCnpj.get(r.cnpjFornecedor) !== tierAlvo) continue;
    for (const e of [r.emailFornecedor, r.pdfEmailExtraido]) {
      if (e && e.includes("@")) emails.add(e.trim().toLowerCase());
    }
  }
  console.log(`Emails únicos: ${emails.size}`);

  const optouts = new Set((await prisma.emailOptOut.findMany({ select: { email: true } })).map(o => o.email.toLowerCase()));
  const pendentes = [...emails].filter(e => !optouts.has(e)).slice(0, limite);
  console.log(`Pendentes (não suprimidos): ${pendentes.length} — validando com concorrência 8...`);

  const stats = { validos: 0, bounce: 0, catchall: 0, disposable: 0, unverifiable: 0, unknown: 0, erros: 0 };
  const marcar = [];
  let idx = 0;
  async function worker() {
    while (idx < pendentes.length) {
      const i = idx++;
      const email = pendentes[i];
      try {
        const r = await verifyEmail(email);
        const cls = classificar({ email, ...r });
        if (!cls) { if (r.valid) stats.validos++; else stats.unknown++; }
        else { stats[cls.source]++; marcar.push({ email, source: cls.source, reason: cls.reason }); }
      } catch { stats.erros++; }
      if ((i + 1) % 25 === 0) console.log(`  ${i + 1}/${pendentes.length} processados...`);
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));

  for (const m of marcar) {
    await prisma.emailOptOut.upsert({ where: { email: m.email }, create: { email: m.email, source: m.source, reason: m.reason }, update: {} });
  }

  console.log("\n===== RESULTADO =====");
  console.log(`Válidos:          ${stats.validos}`);
  console.log(`Bounce (suprim.): ${stats.bounce}`);
  console.log(`Catch-all:        ${stats.catchall}`);
  console.log(`Descartáveis:     ${stats.disposable}`);
  console.log(`Unverifiable:     ${stats.unverifiable}`);
  console.log(`Unknown/timeout:  ${stats.unknown}`);
  console.log(`Erros:            ${stats.erros}`);
  console.log(`Total suprimidos: ${marcar.length}`);
}

main().catch(e => { console.error("ERRO:", e.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());

// Valida o pool APTOS (dedup email+CNPJ, tier A-D, pendente, sem optout)
// pro envio de amanhã — marca mortos em EmailOptOut.
require("dotenv").config({ path: ".env.vercel-prod" });
const { PrismaClient } = require("@prisma/client");
const { verifyEmail } = require("./lib/email-verifier/verifyEmail.js");
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });

const OBJ = ["aliena","comodato","arrendamento","concess","cessão de uso","doação","leilão","termo aditivo","apostila","rescis","prorrog","reajuste","aditamento","locação de imóvel","aluguel de imóvel","locação imóvel"];
const TIP = ["aliena","comodato","arrendamento","concess","cess","doação"];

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

async function main() {
  const limite = parseInt(process.argv[2] ?? "0", 10) || 0; // 0 = todos

  const cand = await prisma.$queryRawUnsafe(`
    SELECT "cnpjFornecedor" cnpj, COALESCE("pdfEmailExtraido","emailFornecedor") email, "valorGlobal"
    FROM "PncpContratoCache"
    WHERE "cnpjFornecedor" IS NOT NULL AND "emailProspeccaoEnviadoEm" IS NULL
      AND ("emailFornecedor" IS NOT NULL OR "pdfEmailExtraido" IS NOT NULL)
      AND "prospeccaoTier" IN ('A','B','C','D')
      ${OBJ.map(t=>`AND objeto NOT ILIKE '%${t}%'`).join(" ")}
      ${TIP.map(t=>`AND "tipoContratoNome" NOT ILIKE '%${t}%'`).join(" ")}`);

  const optouts = new Set((await prisma.emailOptOut.findMany({ select: { email: true } })).map(o => o.email.toLowerCase()));
  const semOptout = cand.filter(r => r.email && !optouts.has(r.email.toLowerCase().trim()));

  // dedup email (maior valor) → dedup CNPJ
  const byEmail = new Map();
  for (const r of semOptout) {
    const e = r.email.toLowerCase().trim();
    const cur = byEmail.get(e);
    if (!cur || (r.valorGlobal ?? 0) > (cur.valorGlobal ?? 0)) byEmail.set(e, r);
  }
  const seen = new Set(); const aptos = [];
  for (const r of byEmail.values()) {
    const c = (r.cnpj ?? "").replace(/\D/g, "");
    if (c && seen.has(c)) continue;
    if (c) seen.add(c);
    aptos.push(r.email.toLowerCase().trim());
  }
  const fila = limite > 0 ? aptos.slice(0, limite) : aptos;
  console.log(`Candidatos: ${cand.length} → aptos únicos: ${aptos.length} → validando ${fila.length}`);

  const stats = { validos: 0, bounce: 0, catchall: 0, disposable: 0, unverifiable: 0, unknown: 0, erros: 0 };
  const marcar = [];
  let idx = 0, t0 = Date.now();
  async function worker() {
    while (idx < fila.length) {
      const i = idx++;
      const email = fila[i];
      try {
        const r = await verifyEmail(email);
        const cls = classificar({ email, ...r });
        if (!cls) { if (r.valid) stats.validos++; else stats.unknown++; }
        else { stats[cls.source]++; marcar.push({ email, source: cls.source, reason: cls.reason }); }
      } catch { stats.erros++; }
      if ((i + 1) % 50 === 0) {
        const decorrido = (Date.now() - t0) / 60000;
        const porMin = (i + 1) / decorrido;
        const falta = (fila.length - i - 1) / porMin;
        console.log(`  ${i + 1}/${fila.length} · válidos=${stats.validos} mortos=${marcar.length} · ETA ~${falta.toFixed(0)}min`);
      }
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

/**
 * Validação SMTP real de TODO o backlog pendente de prospecção.
 *
 * Diferente de validar-emails-local.cjs (que olha 1 data), este varre todas
 * as linhas com emailProspeccaoEnviadoEm = NULL — o mesmo universo que o
 * lote-d/pipeline consome. Cada email passa por verifyEmail() (syntax, MX,
 * disposable, catch-all, SMTP RCPT probe) e os mortos viram EmailOptOut.
 *
 * Uso:
 *   node scripts/validar-pool-pendente.cjs [limite] [concorrencia]
 *
 * Política conservadora (bounce zero):
 *   mailbox_exists=false | sem MX | sintaxe ruim  → source=bounce
 *   catch_all                                   → source=catchall
 *   disposable                                  → source=disposable
 *   mailbox_exists=unknown (servidor recusa probe) → source=unverifiable
 *   timeout/erro de probe                          → source=unverifiable
 *   Política bounce-zero: só fica pendente quem teve mailbox_exists
 *   CONFIRMADO pelo servidor SMTP. Tudo o resto é suprimido.
 */
require("dotenv").config({ path: ".env.vercel-prod" });
const { PrismaClient } = require("@prisma/client");
const { verifyEmail } = require("../lib/email-verifier/verifyEmail");
const prisma = new PrismaClient();

const LIMITE = Math.max(1, parseInt(process.argv[2] ?? "99999", 10));
const CONC = Math.max(1, Math.min(16, parseInt(process.argv[3] ?? "8", 10)));

function classificar(r) {
  const c = r.checks ?? {};
  if (c.disposable) return { source: "disposable", reason: r.reason ?? "dominio descartavel" };
  if (c.catch_all) return { source: "catchall", reason: "dominio catch-all" };
  if (r.valid === false) {
    const fatal = c.syntax === false || c.mx_found === false || c.mailbox_exists === false;
    if (fatal) return { source: "bounce", reason: r.reason ?? "invalido" };
    // Política bounce-zero: timeout/erro de probe também suprime —
    // só passa quem teve mailbox_exists confirmado pelo servidor.
    return { source: "unverifiable", reason: `probe_falhou:${r.reason ?? "timeout"}` };
  }
  // valid=true mas mailbox_exists=unknown → servidor recusa probe.
  if (c.mailbox_exists === "unknown") return { source: "unverifiable", reason: "smtp_unverifiable" };
  return null; // mailbox confirmado
}

async function main() {
  console.log(`Validando backlog pendente · limite=${LIMITE} · conc=${CONC}`);

  // 1. Emails únicos pendentes (mesmo universo do envio)
  const rows = await prisma.pncpContratoCache.findMany({
    where: {
      emailProspeccaoEnviadoEm: null,
      cnpjFornecedor: { not: null },
      OR: [{ emailFornecedor: { not: null } }, { pdfEmailExtraido: { not: null } }],
    },
    select: { emailFornecedor: true, pdfEmailExtraido: true },
  });
  const emails = new Set();
  for (const r of rows) {
    for (const e of [r.pdfEmailExtraido, r.emailFornecedor]) {
      if (e && e.includes("@")) emails.add(e.trim().toLowerCase());
    }
  }
  console.log(`Linhas pendentes: ${rows.length} · emails únicos: ${emails.size}`);

  // 2. Remove já suprimidos
  const optouts = new Set(
    (await prisma.emailOptOut.findMany({ select: { email: true } })).map((o) => o.email.toLowerCase())
  );
  const pendentes = [...emails].filter((e) => !optouts.has(e)).slice(0, LIMITE);
  console.log(`Já suprimidos (pulados): ${emails.size - [...emails].filter((e) => !optouts.has(e)).length}`);
  console.log(`A validar: ${pendentes.length}`);

  // 3. Validação com worker pool
  const stats = { validos: 0, bounce: 0, catchall: 0, disposable: 0, unverifiable: 0, transitorio: 0, erros: 0 };
  const marcar = [];
  let idx = 0, done = 0;

  async function worker() {
    while (idx < pendentes.length) {
      const email = pendentes[idx++];
      try {
        const r = await verifyEmail(email);
        const cls = classificar(r);
        if (!cls) {
          if (r.valid) stats.validos++; else stats.transitorio++;
        } else {
          stats[cls.source] = (stats[cls.source] ?? 0) + 1;
          marcar.push({ email: r.email.toLowerCase(), source: cls.source, reason: cls.reason });
        }
      } catch (_) {
        stats.erros++;
      }
      if (++done % 25 === 0) console.log(`  ${done}/${pendentes.length} · válidos ${stats.validos} · mortos ${marcar.length}`);
    }
  }
  await Promise.all(Array.from({ length: CONC }, worker));

  // 4. Grava supressões
  for (const m of marcar) {
    await prisma.emailOptOut.upsert({
      where: { email: m.email },
      create: { email: m.email, source: m.source, reason: m.reason },
      update: {},
    });
  }

  console.log("\n===== RESULTADO =====");
  console.log(`Válidos (mailbox confirmado): ${stats.validos}`);
  console.log(`Bounce (suprimido):           ${stats.bounce}`);
  console.log(`Catch-all (suprimido):        ${stats.catchall}`);
  console.log(`Descartável (suprimido):      ${stats.disposable}`);
  console.log(`Unverifiable (suprimido):     ${stats.unverifiable}`);
  console.log(`Transitório (não marcado):    ${stats.transitorio}`);
  console.log(`Erros:                        ${stats.erros}`);
  console.log(`Total suprimidos agora:       ${marcar.length}`);
  console.log(`Emails liberados p/ envio:    ${stats.validos} confirmados + ${stats.transitorio} transitórios`);
}

main()
  .catch((e) => { console.error("ERRO:", e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());

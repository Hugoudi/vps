/**
 * Revalidação retroativa: marca como "unverifiable" os emails já validados
 * como VALID mas com mailbox_exists=unknown (servidor recusa probe —
 * UOL/Terra/Hostinger). Esse grupo gerou 3/7 bounces no lote real.
 *
 * Não depende do email-verify-api HTTP — chama lib/email-verifier direto.
 *
 * Uso:
 *   node scripts/revalidar-unverifiable.cjs            # dry-run (só lista)
 *   node scripts/revalidar-unverifiable.cjs --apply    # grava EmailOptOut
 *
 * Escopo: emails de registros ainda não enviados (emailProspeccaoEnviadoEm=null)
 * que não estão em EmailOptOut — o pool real do próximo lote.
 */
// Optouts precisam ir pro banco de PRODUÇÃO — é ele que o envio consulta.
require("dotenv").config({ path: ".env.vercel-prod" });
const { PrismaClient } = require("@prisma/client");
const { verifyEmail } = require("../lib/email-verifier/verifyEmail");
const prisma = new PrismaClient();

const APPLY = process.argv.includes("--apply");
const CONCURRENCY = 4;

async function main() {
  // Emails do pool de envio pendente (doc + internet)
  const rows = await prisma.pncpContratoCache.findMany({
    where: {
      emailProspeccaoEnviadoEm: null,
      OR: [{ emailFornecedor: { not: null } }, { pdfEmailExtraido: { not: null } }],
    },
    select: { emailFornecedor: true, pdfEmailExtraido: true },
  });
  const emails = new Set();
  for (const r of rows) {
    for (const e of [r.pdfEmailExtraido, r.emailFornecedor]) {
      if (e) emails.add(e.toLowerCase().trim());
    }
  }

  const optouts = new Set(
    (await prisma.emailOptOut.findMany({ select: { email: true } })).map((o) => o.email.toLowerCase())
  );
  const pendentes = [...emails].filter((e) => !optouts.has(e));
  console.log(`${pendentes.length} emails pendentes a revalidar (${optouts.size} já suprimidos)`);
  if (!APPLY) console.log("DRY-RUN — passe --apply para gravar.\n");

  const stats = { ok: 0, unverifiable: 0, invalido: 0, catchall: 0, disposable: 0, erro: 0 };
  const marcar = [];
  let totalMarcados = 0;

  for (let i = 0; i < pendentes.length; i += CONCURRENCY) {
    const lote = pendentes.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(lote.map((e) => verifyEmail(e)));
    for (let j = 0; j < lote.length; j++) {
      const email = lote[j];
      const res = results[j];
      if (res.status === "rejected") { stats.erro++; continue; }
      const r = res.value;
      const c = r.checks ?? {};
      if (c.disposable) { stats.disposable++; marcar.push({ email, source: "disposable", reason: "dominio descartavel" }); }
      else if (c.catch_all) { stats.catchall++; marcar.push({ email, source: "catchall", reason: "dominio catch-all" }); }
      else if (r.valid === false && (c.syntax === false || c.mx_found === false || r.reason === "mailbox_not_found")) {
        stats.invalido++; marcar.push({ email, source: "bounce", reason: r.reason ?? "invalido" });
      } else if (r.valid === true && c.mailbox_exists === "unknown") {
        stats.unverifiable++;
        marcar.push({ email, source: "unverifiable", reason: "smtp_unverifiable" });
        console.log(`  unverifiable: ${email}`);
      } else stats.ok++;
    }
    console.log(`${Math.min(i + CONCURRENCY, pendentes.length)}/${pendentes.length}...`);

    // Grava incrementalmente — run longo, não pode perder progresso se morrer
    if (APPLY) {
      const batch = marcar.splice(0);
      totalMarcados += batch.length;
      for (const m of batch) {
        await prisma.emailOptOut.upsert({
          where: { email: m.email },
          create: { email: m.email, source: m.source, reason: m.reason },
          update: { source: m.source, reason: m.reason },
        }).catch(() => {});
      }
    }
  }



  console.log("\n===== RESULTADO =====");
  console.log(`Mailbox confirmada: ${stats.ok}`);
  console.log(`Unverifiable:       ${stats.unverifiable}`);
  console.log(`Inválidos:          ${stats.invalido}`);
  console.log(`Catch-all:          ${stats.catchall}`);
  console.log(`Descartáveis:       ${stats.disposable}`);
  console.log(`Erros/timeout:      ${stats.erro}`);
  console.log(`${APPLY ? "Suprimidos:" : "Seriam suprimidos:"} ${APPLY ? totalMarcados : marcar.length}`);
}

main()
  .catch((e) => { console.error("ERRO:", e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());

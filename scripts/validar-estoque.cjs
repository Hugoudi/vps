/**
 * Valida o ESTOQUE de emails nunca prospectados (PncpContratoCache) via
 * SMTP local — mesma classificação do validar-emails-local, mas sem
 * depender do email-verify-api HTTP: chama lib/email-verifier direto.
 *
 * Uso:
 *   node scripts/validar-estoque.cjs [limite] [concorrencia] [inicio] [fim]
 *
 *   limite       — máx emails a validar (padrão: 5000)
 *   concorrencia — probes SMTP simultâneos (padrão: 6 — respeita o MX alvo)
 *   inicio/fim   — janela de dataPublicacao (padrão: últimos 60 dias)
 *
 * Ordem: mais recentes primeiro (lead fresco vale mais).
 * Marcas em EmailOptOut: bounce | catchall | disposable | unverifiable.
 * Retomável: já suprimidos são pulados — rodar de novo continua.
 */
require("dotenv").config({ path: ".env.vercel-prod" });
const { PrismaClient } = require("@prisma/client");
const { verifyEmail } = require("../lib/email-verifier/verifyEmail");
const prisma = new PrismaClient();

const LIMITE = parseInt(process.argv[2] ?? "5000", 10);
const CONC = Math.max(1, parseInt(process.argv[3] ?? "6", 10));
const INI = process.argv[4] ?? new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
const FIM = process.argv[5] ?? new Date().toISOString().slice(0, 10);

function classificar(r) {
  const c = r.checks ?? {};
  if (c.disposable) return { source: "disposable", reason: r.reason ?? "dominio descartavel" };
  if (c.catch_all) return { source: "catchall", reason: "dominio catch-all" };
  if (r.valid === false) {
    const fatal = c.syntax === false || c.mx_found === false || r.reason === "mailbox_not_found";
    if (fatal) return { source: "bounce", reason: r.reason ?? "invalido" };
    return null; // timeout/bloqueio → Resend captura depois
  }
  if (c.mailbox_exists === "unknown") return { source: "unverifiable", reason: "smtp_unverifiable" };
  return null; // mailbox confirmado
}

async function main() {
  const inicio = new Date(INI + "T00:00:00.000Z");
  const fim = new Date(FIM + "T23:59:59.999Z");

  // emails únicos nunca prospectados na janela, mais recentes primeiro
  const rows = await prisma.pncpContratoCache.findMany({
    where: {
      dataPublicacao: { gte: inicio, lte: fim },
      emailFornecedor: { not: null, not: "" },
      emailProspeccaoEnviadoEm: null,
    },
    select: { emailFornecedor: true },
    orderBy: { dataPublicacao: "desc" },
  });
  const unicos = [...new Set(rows.map(r => r.emailFornecedor.trim().toLowerCase()))];
  console.log(`Estoque nunca prospectado na janela: ${unicos.length} emails únicos`);

  const optouts = new Set(
    (await prisma.emailOptOut.findMany({ select: { email: true } })).map(o => o.email.toLowerCase())
  );
  const pendentes = unicos.filter(e => !optouts.has(e)).slice(0, LIMITE);
  console.log(`Pendentes a validar: ${pendentes.length} (limite ${LIMITE}, conc ${CONC})`);
  if (!pendentes.length) { console.log("Nada a fazer."); return; }

  const stats = { validos: 0, bounce: 0, catchall: 0, disposable: 0, unverifiable: 0, neutros: 0, erros: 0 };
  const t0 = Date.now();
  let i = 0;

  async function worker() {
    while (i < pendentes.length) {
      const idx = i++;
      const email = pendentes[idx];
      try {
        const r = await verifyEmail(email);
        const cls = classificar(r);
        if (!cls) {
          if (r.valid) stats.validos++; else stats.neutros++;
        } else {
          stats[cls.source]++;
          await prisma.emailOptOut.upsert({
            where: { email },
            update: { source: cls.source, reason: cls.reason },
            create: { email, source: cls.source, reason: cls.reason },
          });
        }
      } catch (e) {
        stats.erros++;
      }
      const done = idx + 1;
      if (done % 25 === 0 || done === pendentes.length) {
        const min = (Date.now() - t0) / 60000;
        const eta = min / done * (pendentes.length - done);
        console.log(
          `  ${done}/${pendentes.length} · ok:${stats.validos} bounce:${stats.bounce} catch:${stats.catchall} unv:${stats.unverifiable} neutro:${stats.neutros} err:${stats.erros} · ${min.toFixed(0)}min · ETA ${eta.toFixed(0)}min`
        );
      }
    }
  }
  await Promise.all(Array.from({ length: CONC }, worker));

  const restam = pendentes.length - stats.bounce - stats.catchall - stats.disposable - stats.unverifiable;
  console.log(`\nFIM — ${stats.validos} confirmados + ${stats.neutros} neutros (vão pro envio)`);
  console.log(`Suprimidos: ${stats.bounce} bounce + ${stats.catchall} catchall + ${stats.disposable} disposable + ${stats.unverifiable} unverifiable`);
  console.log(`DOS ${pendentes.length} VALIDADOS, SOBRAM ${restam} enviáveis (${(100 * restam / pendentes.length).toFixed(0)}%)`);
  await prisma.$disconnect();
}

main().catch(async (e) => { console.error("ERR:", e); await prisma.$disconnect(); process.exit(1); });

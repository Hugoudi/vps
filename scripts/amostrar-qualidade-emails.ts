/**
 * Amostra de qualidade do estoque de emails: sonda SMTP real numa
 * amostra dos pendentes e reporta a distribuição de vereditos.
 *
 *   npx tsx scripts/amostrar-qualidade-emails.ts [--n=150]
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { createRequire } from "module";

const req = createRequire(process.cwd() + "/lib/x.js");
const { verifyEmail } = req("./email-verifier/verifyEmail.js");

const prisma = process.env.PRISMA_TRANSPORT === "tcp"
  ? new PrismaClient()
  : new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });

const N = parseInt(process.argv.find(a => a.startsWith("--n="))?.split("=")[1] ?? "150", 10);
const CONC = 5;

function veredito(r: any): string {
  const c = r?.checks;
  if (!c) return "transient";
  if (c.disposable) return "disposable";
  if (c.catch_all) return "catchall";
  if (c.mailbox_exists === true || c.mailbox_exists === "true") return "ok";
  if (c.mailbox_exists === false || c.mailbox_exists === "false") return "bounce";
  if (!c.mx_found || !c.smtp_connectable) return "bounce";
  return "transient";
}

async function main() {
  // Amostra: pendentes do ContratoCache + ProspectEmail (estoque novo)
  const [cacheRows, prospectRows] = await Promise.all([
    prisma.pncpContratoCache.findMany({
      where: {
        cnpjFornecedor: { not: null }, emailProspeccaoEnviadoEm: null,
        OR: [{ emailFornecedor: { not: null } }, { pdfEmailExtraido: { not: null } }],
      },
      select: { emailFornecedor: true, pdfEmailExtraido: true },
      take: 5000,
    }),
    prisma.prospectEmail.findMany({
      where: { email: { not: "" } },
      select: { email: true },
      take: 5000,
    }).catch(() => [] as { email: string }[]),
  ]);

  const cacheEmails = [...new Set(cacheRows.map(r => (r.pdfEmailExtraido || r.emailFornecedor || "").toLowerCase()).filter(Boolean))];
  const prospectEmails = [...new Set(prospectRows.map(r => r.email.toLowerCase()))];

  // Mistura proporcional: 70% cache (estoque maduro), 30% prospect (novo)
  const nCache = Math.floor(N * 0.7);
  const sample = [
    ...cacheEmails.sort(() => Math.random() - 0.5).slice(0, nCache),
    ...prospectEmails.sort(() => Math.random() - 0.5).slice(0, N - nCache),
  ];
  console.log(`amostra: ${sample.length} emails (${nCache} cache + ${N - nCache} prospect)`);

  const tally: Record<string, number> = {};
  let i = 0, done = 0;
  const t0 = Date.now();
  await Promise.all(Array.from({ length: CONC }, async () => {
    while (i < sample.length) {
      const email = sample[i++];
      try {
        const r = await verifyEmail(email);
        const v = veredito(r);
        tally[v] = (tally[v] ?? 0) + 1;
      } catch {
        tally.transient = (tally.transient ?? 0) + 1;
      }
      done++;
      if (done % 25 === 0) {
        const min = ((Date.now() - t0) / 60000).toFixed(1);
        console.log(`   ${done}/${sample.length} sondados · ${min}min`);
      }
    }
  }));

  console.log("\n═══ QUALIDADE DA AMOSTRA ═══");
  const total = sample.length;
  for (const [k, v] of Object.entries(tally).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${k.padEnd(12)} ${String(v).padStart(4)}  (${((v / total) * 100).toFixed(1)}%)`);
  }
  const ok = tally.ok ?? 0;
  const mortos = (tally.bounce ?? 0) + (tally.disposable ?? 0);
  console.log(`\nENVIA com certeza: ${ok} (${((ok / total) * 100).toFixed(0)}%)`);
  console.log(`MORTOS confirmados: ${mortos} (${((mortos / total) * 100).toFixed(0)}%)`);
  console.log(`INCONCLUSIVOS (transient/catchall/unverifiable): ${total - ok - mortos}`);
  await prisma.$disconnect();
}

main().catch(e => { console.error("FATAL:", e); process.exit(1); });

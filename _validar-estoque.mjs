import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
import pkg from "./lib/email-verifier/verifyEmail.js";
const { verifyEmail } = pkg;
const prisma = new PrismaClient();

const CONC = 8;
const rows = await prisma.pncpContratoCache.findMany({
  where: { cnpjFornecedor: { not: null }, emailProspeccaoEnviadoEm: null,
           OR: [{ emailFornecedor: { not: null } }, { pdfEmailExtraido: { not: null } }] },
  select: { emailFornecedor: true, pdfEmailExtraido: true },
});
const uniq = [...new Set(rows.map(r => (r.pdfEmailExtraido || r.emailFornecedor || "").toLowerCase().trim()).filter(Boolean))];
const optset = new Set((await prisma.emailOptOut.findMany({ where: { email: { in: uniq } }, select: { email: true } })).map(o => o.email));
const aValidar = uniq.filter(e => !optset.has(e));
console.log(`únicos pendentes: ${uniq.length} · já suprimidos: ${optset.size} · A VALIDAR: ${aValidar.length}`);

const mapFonte = (r) => {
  if (r.checks?.disposable) return "disposable";
  if (r.checks?.catch_all) return "catchall";
  if (r.checks?.mailbox_exists === "unknown" && r.checks?.smtp_connectable) return "unverifiable";
  if (!r.valid && (r.reason === "smtp_timeout" || !r.checks?.smtp_connectable)) return null; // transient — não marca
  if (!r.valid) return "bounce";
  return null;
};

let done = 0, ok = 0, bounce = 0, catchall = 0, unv = 0, disp = 0, transient = 0;
const fila = [...aValidar];
await Promise.all(Array.from({ length: CONC }, async () => {
  while (fila.length) {
    const email = fila.shift();
    try {
      const r = await verifyEmail(email);
      const fonte = mapFonte(r);
      if (fonte === null && r.valid && r.checks?.mailbox_exists === true) ok++;
      else if (fonte === null) transient++;
      else {
        await prisma.emailOptOut.upsert({
          where: { email }, create: { email, source: fonte }, update: {},
        });
        if (fonte === "bounce") bounce++; else if (fonte === "catchall") catchall++;
        else if (fonte === "unverifiable") unv++; else disp++;
      }
    } catch { transient++; }
    if (++done % 100 === 0) console.log(`${done}/${aValidar.length} · ok:${ok} bounce:${bounce} catchall:${catchall} unverif:${unv} disp:${disp} transient:${transient}`);
  }
}));
console.log(`FIM · ok:${ok} bounce:${bounce} catchall:${catchall} unverif:${unv} disposable:${disp} transient:${transient}`);
await prisma.$disconnect();

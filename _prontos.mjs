import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

const rows = await prisma.pncpContratoCache.findMany({
  where: { cnpjFornecedor: { not: null }, emailProspeccaoEnviadoEm: null,
           OR: [{ emailFornecedor: { not: null } }, { pdfEmailExtraido: { not: null } }] },
  select: { emailFornecedor: true, pdfEmailExtraido: true, valorGlobal: true },
});
const uniq = [...new Set(rows.map(r => (r.pdfEmailExtraido || r.emailFornecedor || "").toLowerCase().trim()).filter(Boolean))];
const opts = new Set((await prisma.emailOptOut.findMany({ where: { email: { in: uniq } }, select: { email: true } })).map(o => o.email));
const prontos = uniq.filter(e => !opts.has(e));
const com5k = new Set(rows.filter(r => (r.valorGlobal ?? 0) >= 5000)
  .map(r => (r.pdfEmailExtraido || r.emailFornecedor || "").toLowerCase().trim()));
const prontos5k = prontos.filter(e => com5k.has(e));

const marcados = await prisma.emailOptOut.count();
console.log(JSON.stringify({ unicosNaFila: uniq.length, suprimidos: opts.size, PRONTOS_AGORA: prontos.length, prontosComValor5k: prontos5k.length, optOutTotal: marcados }, null, 2));
await prisma.$disconnect();

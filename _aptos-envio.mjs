import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });

const OBJ = ["aliena","comodato","arrendamento","concess","cessão de uso","doação","leilão","termo aditivo","apostila","rescis","prorrog","reajuste","aditamento","locação de imóvel","aluguel de imóvel","locação imóvel"];
const TIP = ["aliena","comodato","arrendamento","concess","cess","doação"];

const objNot = OBJ.map(t=>`AND objeto NOT ILIKE '%${t}%'`).join(" ");
const tipNot = TIP.map(t=>`AND "tipoContratoNome" NOT ILIKE '%${t}%'`).join(" ");

// 1) candidatos no nível do banco (mesmos filtros do pipeline, ignorarData)
const cand = await prisma.$queryRawUnsafe(`
  SELECT "numeroControlePNCP", "cnpjFornecedor",
         COALESCE("pdfEmailExtraido","emailFornecedor") email,
         "valorGlobal"
  FROM "PncpContratoCache"
  WHERE "cnpjFornecedor" IS NOT NULL
    AND "emailProspeccaoEnviadoEm" IS NULL
    AND ("emailFornecedor" IS NOT NULL OR "pdfEmailExtraido" IS NOT NULL)
    AND "prospeccaoTier" IN ('A','B','C','D')
    ${objNot} ${tipNot}`);
console.log("linhas candidatas (tier A-D, c/ email, pendentes):", cand.length);

// 2) remove optouts
const opts = await prisma.$queryRawUnsafe(`SELECT lower(email) e FROM "EmailOptOut"`);
const optSet = new Set(opts.map(o=>o.e));
const semOptout = cand.filter(r=>r.email && !optSet.has(r.email.toLowerCase().trim()));
console.log("após remover optouts:", semOptout.length);

// 3) dedup por email (1 por endereço) — como o pipeline faz via docsByDest
const byEmail = new Map();
for (const r of semOptout) {
  const e = r.email.toLowerCase().trim();
  const cur = byEmail.get(e);
  if (!cur || (r.valorGlobal??0) > (cur.valorGlobal??0)) byEmail.set(e, r);
}
console.log("emails únicos:", byEmail.size);

// 4) dedup por CNPJ (1 por empresa)
const seen = new Set(); let final = 0; const cnpjs = new Set();
for (const r of byEmail.values()) {
  const c = (r.cnpjFornecedor??"").replace(/\D/g,"");
  if (c && seen.has(c)) continue;
  if (c) seen.add(c);
  final++; if (c) cnpjs.add(c);
}
console.log("APTOS (dedup email+CNPJ):", final, "· CNPJs únicos:", cnpjs.size);

// 5) distribuição por tier aproximada dos que sobram
await prisma.$disconnect();

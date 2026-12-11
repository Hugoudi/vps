import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });

const [pend] = await prisma.$queryRawUnsafe(`
  SELECT count(*)::int linhas,
         count(*) FILTER (WHERE "emailFornecedor" IS NOT NULL OR "pdfEmailExtraido" IS NOT NULL)::int com_email,
         count(DISTINCT "cnpjFornecedor")::int cnpjs,
         count(DISTINCT lower(COALESCE("pdfEmailExtraido","emailFornecedor")))::int emails_unicos
  FROM "PncpContratoCache"
  WHERE "emailProspeccaoEnviadoEm" IS NULL`);
console.log("pendentes (nunca enviados):", pend);

const [hoje] = await prisma.$queryRawUnsafe(`
  SELECT count(DISTINCT lower(COALESCE("pdfEmailExtraido","emailFornecedor")))::int emails_hoje
  FROM "PncpContratoCache" WHERE "emailProspeccaoEnviadoEm" >= CURRENT_DATE`);
console.log("marcados como enviados hoje:", hoje.emails_hoje);

const [sup] = await prisma.$queryRawUnsafe(`SELECT count(*)::int c FROM "EmailOptOut"`);
console.log("optouts totais:", sup.c);

// faixa de datas do estoque pendente
const faixas = await prisma.$queryRawUnsafe(`
  SELECT date_trunc('month', "dataPublicacao") mes, count(*)::int c
  FROM "PncpContratoCache" WHERE "emailProspeccaoEnviadoEm" IS NULL
  GROUP BY 1 ORDER BY 1 DESC LIMIT 8`);
console.log("pendentes por mês:", faixas);
await prisma.$disconnect();

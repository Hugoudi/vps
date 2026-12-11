import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const r = await prisma.$queryRaw`
  SELECT count(*) FILTER (WHERE "emailFornecedor" IS NOT NULL OR "pdfEmailExtraido" IS NOT NULL)::int as com_email,
         count(*) FILTER (WHERE ("emailFornecedor" IS NOT NULL OR "pdfEmailExtraido" IS NOT NULL) AND "emailProspeccaoEnviadoEm" IS NULL)::int as pendente,
         count(DISTINCT COALESCE("pdfEmailExtraido","emailFornecedor")) FILTER (WHERE ("emailFornecedor" IS NOT NULL OR "pdfEmailExtraido" IS NOT NULL) AND "emailProspeccaoEnviadoEm" IS NULL)::int as emails_unicos_pendentes
  FROM "PncpContratoCache" WHERE "cnpjFornecedor" IS NOT NULL`;
const d2 = await prisma.$queryRaw`
  SELECT count(*) FILTER (WHERE "enrichedAt" >= '2026-11-20')::int as enr_hj,
         count(DISTINCT "emailFornecedor") FILTER (WHERE "emailFornecedor" IS NOT NULL AND "enrichedAt" >= '2026-11-19')::int as uniq_novos
  FROM "PncpContratoCache"`;
console.log(JSON.stringify({ ...r[0], ...d2[0] }, null, 2));
await prisma.$disconnect();

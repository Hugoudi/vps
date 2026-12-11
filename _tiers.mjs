import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const r = await prisma.$queryRawUnsafe(`
  SELECT COALESCE("prospeccaoTier",'NULL') tier, count(*)::int c,
         count(*) FILTER (WHERE "emailFornecedor" IS NOT NULL OR "pdfEmailExtraido" IS NOT NULL)::int com_email
  FROM "PncpContratoCache"
  WHERE "emailProspeccaoEnviadoEm" IS NULL AND "cnpjFornecedor" IS NOT NULL
  GROUP BY 1 ORDER BY 2 DESC`);
console.table(r);
await prisma.$disconnect();

import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
// bounce por dia (7 dias) + total histórico
const dias = await prisma.$queryRawUnsafe(`
  SELECT "createdAt"::date dia,
         count(*) FILTER (WHERE event='email:sent')::int enviados,
         count(*) FILTER (WHERE event='email:bounced')::int bounces,
         count(*) FILTER (WHERE event='email:bounced' AND data->>'kind'='hard')::int hard
  FROM "FunnelEvent"
  WHERE "createdAt" >= CURRENT_DATE - 8
  GROUP BY 1 ORDER BY 1`);
console.table(dias);
const tot = await prisma.$queryRawUnsafe(`
  SELECT count(*) FILTER (WHERE event='email:sent')::int enviados,
         count(*) FILTER (WHERE event='email:bounced')::int bounces
  FROM "FunnelEvent" WHERE event IN ('email:sent','email:bounced')`);
console.log("TOTAL histórico:", tot[0]);
// detalhe dos bounces de hoje — hard ou soft?
const hoje = await prisma.$queryRawUnsafe(`
  SELECT data, "createdAt"::time(0) h FROM "FunnelEvent"
  WHERE event='email:bounced' AND "createdAt" >= CURRENT_DATE ORDER BY 3 DESC LIMIT 15`);
console.log("\nbounces de hoje:"); hoje.forEach(b=>console.log(b.h, JSON.stringify(b.data).slice(0,120)));
await prisma.$disconnect();

import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const ini = new Date(); ini.setHours(0,0,0,0);
const rows = await prisma.$queryRawUnsafe(`
  SELECT COALESCE("utmCampaign",'-') camp, COALESCE("campaignId"::text,'-') cid, count(*)::int c
  FROM "FunnelEvent" WHERE event='email:sent' AND "createdAt" >= $1
  GROUP BY 1,2 ORDER BY 3 DESC`, ini);
console.table(rows);
// amostra do campo data
const s = await prisma.$queryRawUnsafe(`SELECT data FROM "FunnelEvent" WHERE event='email:sent' AND "createdAt" >= $1 LIMIT 3`, ini);
console.log("amostra data:", JSON.stringify(s).slice(0,400));
await prisma.$disconnect();

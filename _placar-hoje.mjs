import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const ini = new Date(); ini.setHours(0,0,0,0);
const ev = await prisma.$queryRawUnsafe(`
  SELECT event, count(*)::int c FROM "FunnelEvent"
  WHERE "createdAt" >= $1 GROUP BY 1 ORDER BY 2 DESC`, ini);
console.table(ev);
const signups = await prisma.$queryRawUnsafe(`
  SELECT o.name, o."createdAt" FROM "Organization" o
  WHERE o."createdAt" >= $1 ORDER BY 2`, ini);
console.log("signups hoje:", signups.length, signups.map(s=>`${s.name} ${s.createdAt.toISOString().slice(11,16)}`));
await prisma.$disconnect();

import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const ini = new Date(); ini.setHours(0,0,0,0);
const orgs = await prisma.$queryRawUnsafe(`SELECT name,"createdAt" FROM "Organization" WHERE "createdAt">=$1 ORDER BY 2`, ini);
console.log("orgs hoje:", orgs.length, orgs.map(o=>`${o.name} ${o.createdAt.toISOString().slice(11,16)}Z`));
const ev = await prisma.$queryRawUnsafe(`SELECT event,count(*)::int c FROM "FunnelEvent" WHERE "createdAt">=$1 AND event LIKE 'signup%' GROUP BY 1`, ini);
console.table(ev);
await prisma.$disconnect();

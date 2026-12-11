import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const rows = await prisma.$queryRawUnsafe(`
  SELECT "createdAt"::date dia, event, count(*)::int c
  FROM "FunnelEvent"
  WHERE event IN ('signup:start','signup:complete','convite:viewed','email:clicked','email:opened')
    AND "createdAt" >= '2026-11-10'
  GROUP BY 1,2 ORDER BY 1,2`);
const dias = {};
for (const r of rows) { const d=r.dia.toISOString().slice(0,10); (dias[d]??={})[r.event]=r.c; }
for (const [d,v] of Object.entries(dias)) console.log(d, JSON.stringify(v));
// orgs criadas por dia
const orgs = await prisma.$queryRawUnsafe(`
  SELECT "createdAt"::date dia, count(*)::int c FROM "Organization"
  WHERE "createdAt" >= '2026-11-10' GROUP BY 1 ORDER BY 1`);
console.log("\norgs/dia:"); orgs.forEach(o=>console.log(o.dia.toISOString().slice(0,10), o.c));
await prisma.$disconnect();

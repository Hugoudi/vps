import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const ini = new Date(); ini.setHours(0,0,0,0);
const ev = await prisma.$queryRawUnsafe(`
  SELECT o.name, e.event, e.data, e."createdAt"
  FROM "FunnelEvent" e LEFT JOIN "Organization" o ON o.id=e."organizationId"
  WHERE e."createdAt">=$1 AND e.event IN ('welcome:step_viewed','onboarding:step','onboarding:completed')
  ORDER BY o.name, e."createdAt"`, ini);
for (const r of ev) console.log((r.name||'?').slice(0,36).padEnd(38), r.event.padEnd(22), JSON.stringify(r.data)?.slice(0,60), r.createdAt.toISOString().slice(11,16));
await prisma.$disconnect();

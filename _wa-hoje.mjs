import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const ini = new Date(); ini.setHours(0,0,0,0);
const j = await prisma.$queryRawUnsafe(`
  SELECT j.*, o.name AS org_name, o."createdAt" AS org_at
  FROM "WhatsJourney" j LEFT JOIN "Organization" o ON o.id = j."organizationId"
  WHERE j."createdAt" >= $1 ORDER BY j."createdAt"`, ini);
for (const r of j) console.log(JSON.stringify(r));
console.log('--- mensagens ---');
const m = await prisma.$queryRawUnsafe(`
  SELECT m.*, j."organizationId" FROM "WhatsJourneyMessage" m
  JOIN "WhatsJourney" j ON j.id = m."journeyId"
  WHERE j."createdAt" >= $1 ORDER BY m."createdAt"`, ini);
for (const r of m) console.log(r.createdAt?.toISOString?.().slice(11,16), '| sent:', !!r.sentAt, '| delivered:', !!r.deliveredAt, '| replied:', !!r.repliedAt, '|', (r.body||r.message||'').slice(0,80));
await prisma.$disconnect();

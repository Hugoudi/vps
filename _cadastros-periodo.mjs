import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const rows = await prisma.$queryRawUnsafe(`
  SELECT o.name, o."createdAt"::date dia, count(*) OVER (PARTITION BY o."createdAt"::date) total_dia
  FROM "Organization" o
  WHERE o."createdAt" >= '2026-11-15' ORDER BY o."createdAt"`);
const porDia = {};
for (const r of rows) { const d = r.dia.toISOString().slice(0,10); (porDia[d] ??= []).push(r.name); }
for (const [d, names] of Object.entries(porDia)) console.log(`\n${d} — ${names.length}:\n  ${names.join("\n  ")}`);
console.log(`\nTOTAL 15-18/11: ${rows.length}`);
await prisma.$disconnect();

import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
for (const dia of ["2026-11-17","2026-11-18"]) {
  const rows = await prisma.$queryRawUnsafe(`
    SELECT event, count(*)::int c, min("createdAt")::time(0) primeiro, max("createdAt")::time(0) ultimo
    FROM "FunnelEvent"
    WHERE "createdAt" >= $1::date AND "createdAt" < $1::date + 1
      AND event IN ('email:sent','email:clicked','convite:viewed','signup:start','signup:complete','email:bounced','opt_out')
    GROUP BY 1 ORDER BY 1`, dia);
  console.log(`\n=== ${dia} ===`);
  rows.forEach(r=>console.log(`${r.event.padEnd(18)} ${String(r.c).padStart(4)}  ${r.primeiro}→${r.ultimo}`));
}
await prisma.$disconnect();

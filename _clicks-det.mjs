import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
for (const dia of ["2026-11-17","2026-11-18"]) {
  const rows = await prisma.$queryRawUnsafe(`
    SELECT data->>'visitorKind' vk, data->>'url' url, count(*)::int c
    FROM "FunnelEvent"
    WHERE event='email:clicked' AND "createdAt" >= $1::date AND "createdAt" < $1::date + 1
    GROUP BY 1,2 ORDER BY 3 DESC`, dia);
  console.log(`\n=== ${dia} ===`);
  rows.forEach(r=>console.log(`vk=${r.vk ?? 'null'}  ${String(r.c).padStart(3)}  ${r.url ?? ''}`.slice(0,140)));
}
await prisma.$disconnect();

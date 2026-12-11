import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });

const ontem = new Date("2026-11-17T00:00:00");
const hoje = new Date("2026-11-18T00:00:00");

const bounces = await prisma.funnelEvent.findMany({
  where: { event: "email:bounced", createdAt: { gte: ontem, lt: hoje } },
  select: { createdAt: true, data: true },
  orderBy: { createdAt: "asc" },
});
console.log(`=== BOUNCES 17/11: ${bounces.length} ===`);
for (const b of bounces) console.log(`  ${b.createdAt.toISOString().slice(11,19)} ${JSON.stringify(b.data).slice(0,140)}`);

const sent = await prisma.funnelEvent.count({ where: { event: "email:sent", createdAt: { gte: ontem, lt: hoje } } });
console.log(`\nemail:sent 17/11: ${sent} → taxa: ${(bounces.length/sent*100).toFixed(1)}%`);

// e de hoje
const b2 = await prisma.funnelEvent.findMany({ where: { event: "email:bounced", createdAt: { gte: hoje } }, select: { createdAt: true, data: true } });
console.log(`\nbounces hoje: ${b2.length}`); for (const b of b2) console.log("  ", JSON.stringify(b.data).slice(0,140));
await prisma.$disconnect();

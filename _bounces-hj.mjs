import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const hoje = new Date(); hoje.setHours(0,0,0,0);
const b = await prisma.funnelEvent.findMany({
  where: { event: "email:bounced", createdAt: { gte: hoje } },
  select: { createdAt: true, data: true }, orderBy: { createdAt: "asc" },
});
console.log(`bounces hoje: ${b.length}`);
for (const x of b) console.log(` ${x.createdAt.toISOString().slice(11,19)} ${JSON.stringify(x.data).slice(0,160)}`);
await prisma.$disconnect();

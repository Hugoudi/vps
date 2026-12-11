import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const hoje = new Date(); hoje.setHours(0,0,0,0);
const sents = await prisma.funnelEvent.findMany({
  where: { event: "email:sent", createdAt: { gte: hoje } },
  select: { createdAt: true }, orderBy: { createdAt: "asc" },
});
console.log(`email:sent hoje: ${sents.length}`);
if (sents.length) {
  console.log(`primeiro: ${sents[0].createdAt.toISOString().slice(11,19)} UTC | último: ${sents[sents.length-1].createdAt.toISOString().slice(11,19)} UTC`);
  // por hora
  const porHora = {};
  for (const s of sents) { const h = s.createdAt.toISOString().slice(0,13); porHora[h] = (porHora[h]||0)+1; }
  for (const h of Object.keys(porHora).sort()) console.log(`  ${h}h: ${porHora[h]}`);
}
await prisma.$disconnect();

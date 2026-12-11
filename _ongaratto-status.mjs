import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const org = await prisma.organization.findFirst({ where: { name: { contains: "ONGARATTO" } } });
console.log("cadastro:", org.createdAt.toISOString());
console.log("status:", org.status, "| trialEnds:", org.trialEndsAt?.toISOString().slice(0,10));
const user = await prisma.user.findFirst({ where: { organizationId: org.id }, select: { email: true, name: true } });
console.log("user:", user?.email, user?.name);
const company = await prisma.company.findFirst({ where: { organizationId: org.id }, select: { telefone: true, cidade: true, uf: true } });
console.log("company:", JSON.stringify(company));
const evs = await prisma.funnelEvent.findMany({
  where: { organizationId: org.id },
  select: { event: true, createdAt: true, data: true },
  orderBy: { createdAt: "asc" },
});
console.log(`\neventos: ${evs.length}`);
for (const e of evs) console.log(`  ${e.createdAt.toISOString().slice(11,19)} ${e.event} ${e.data ? JSON.stringify(e.data).slice(0,70) : ""}`);
await prisma.$disconnect();

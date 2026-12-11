import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const hoje = new Date(); hoje.setHours(0,0,0,0);
console.log("hoje >=", hoje.toISOString());

const ev = await prisma.funnelEvent.groupBy({ by: ["event"], where: { createdAt: { gte: hoje } }, _count: true, orderBy: { _count: { event: "desc" } } });
for (const e of ev) console.log(`  ${e.event}: ${e._count}`);

const sents = await prisma.funnelEvent.findMany({ where: { event: "email:sent", createdAt: { gte: hoje } }, select: { createdAt: true }, orderBy: { createdAt: "asc" } });
if (sents.length) console.log(`\nprimeiro envio: ${sents[0].createdAt.toISOString()} | último: ${sents[sents.length-1].createdAt.toISOString()}`);

const cad = await prisma.organization.count({ where: { createdAt: { gte: hoje } } });
console.log(`\ncadastros hoje: ${cad}`);
await prisma.$disconnect();

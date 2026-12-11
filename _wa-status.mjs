import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });

// ONGARATTO journey
const org = await prisma.organization.findFirst({ where: { name: { contains: "ONGARATTO" } } });
const j = await prisma.whatsJourney.findFirst({ where: { organizationId: org.id }, orderBy: { createdAt: "desc" } });
console.log("ONGARATTO journey:", j ? JSON.stringify({ numero: j.numero, status: j.status, step: j.step, nextActionAt: j.nextActionAt, lastSentAt: j.lastSentAt }, null, 0) : "NENHUMA");

// todos os journeys ativos hoje
const js = await prisma.whatsJourney.findMany({
  where: { status: "active" },
  select: { numero: true, organization: { select: { name: true } }, step: true, nextActionAt: true, lastSentAt: true, updatedAt: true },
  orderBy: { updatedAt: "desc" }, take: 12,
});
console.log(`\njourneys ativos: ${js.length}`);
for (const x of js) console.log(`  ${x.organization.name.slice(0,28)} | ${x.numero} | step${x.step} | próx:${x.nextActionAt?.toISOString().slice(5,16) ?? "-"} | último envio:${x.lastSentAt?.toISOString().slice(5,16) ?? "-"}`);

// últimas mensagens enviadas (wa_sales lead msgs)
const leads = await prisma.waSalesLead.findMany({
  where: { updatedAt: { gte: new Date(Date.now()-12*3600*1000) } },
  select: { numero: true, lastMessageAt: true, temperature: true, updatedAt: true, organization: { select: { name: true } } },
  orderBy: { updatedAt: "desc" }, take: 10,
});
console.log("\nwaSalesLead recentes:");
for (const l of leads) console.log(`  ${l.numero} ${l.organization?.name?.slice(0,25) ?? "(sem org)"} temp:${l.temperature} upd:${l.updatedAt.toISOString().slice(11,16)}`);
await prisma.$disconnect();

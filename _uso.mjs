import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const hoje = new Date(); hoje.setUTCHours(0,0,0,0);

// eventos de onboarding/ativação de hoje por org
const evs = await prisma.funnelEvent.findMany({
  where: { createdAt: { gte: hoje }, event: { notIn: ["email:sent","email:delivered","email:bounced","email:complained"] } },
  select: { event: true, organizationId: true, email: true, createdAt: true, data: true },
  orderBy: { createdAt: "asc" }, take: 200,
});
const porOrg = {};
for (const e of evs) {
  const k = e.organizationId || e.email || "?";
  (porOrg[k] = porOrg[k] || []).push(`${e.createdAt.toISOString().slice(11,16)} ${e.event}`);
}
console.log(JSON.stringify(porOrg, null, 2));

// radares e uso de IA
const [radares, aiUso] = await Promise.all([
  prisma.keyword.findMany({ where: { createdAt: { gte: hoje } }, select: { organizationId: true, keyword: true }, take: 30 }),
  prisma.aiUsageLog.count({ where: { createdAt: { gte: hoje } } }).catch(() => -1),
]);
console.log("keywords criadas hoje:", radares.length, "| orgs:", [...new Set(radares.map(r=>r.organizationId))].length, "| uso IA hoje:", aiUso);
await prisma.$disconnect();

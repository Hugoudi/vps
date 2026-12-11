import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const hoje = new Date(); hoje.setUTCHours(0,0,0,0);

const ev = await prisma.$queryRaw`
  SELECT event, count(*)::int n FROM "FunnelEvent"
  WHERE "createdAt" >= ${hoje} GROUP BY 1 ORDER BY 2 DESC`;
const bf = await prisma.organization.count({ where: { bfPromo: true } });
const signupsHj = await prisma.user.findMany({
  where: { createdAt: { gte: hoje } },
  select: { name: true, email: true, createdAt: true, organization: { select: { name: true, status: true, bfPromo: true } } },
  take: 15, orderBy: { createdAt: "desc" },
});
const opt = await prisma.emailOptOut.groupBy({ by: ["source"], _count: true, where: { createdAt: { gte: hoje } } }).catch(()=>null);
console.log(JSON.stringify({ funilHoje: ev, orgsBF: bf, signupsHoje: signupsHj, optoutsHoje: opt }, null, 2));
await prisma.$disconnect();

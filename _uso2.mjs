import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const hoje = new Date(); hoje.setUTCHours(0,0,0,0);
// descobre modelo de keyword
const models = Object.keys(prisma).filter(k => !k.startsWith("_") && !k.startsWith("$"));
const kwModel = models.find(m => /keyword/i.test(m));
console.log("modelo keyword:", kwModel);
if (kwModel) {
  const r = await prisma[kwModel].findMany({ where: { createdAt: { gte: hoje } }, take: 30 });
  console.log("criadas hoje:", r.length, "amostra:", r.slice(0,8).map(x => x.keyword ?? x.term ?? JSON.stringify(x).slice(0,60)));
}
// eventos de uso real (page_view, radar, bids, proposals) de hoje por org
const uso = await prisma.$queryRaw`
  SELECT "organizationId", array_agg(DISTINCT event) evs, count(*)::int n
  FROM "FunnelEvent"
  WHERE "createdAt" >= ${hoje} AND event IN ('app:page_view','onboarding:completed','radar:configured','onboarding:radar_configured','ai:analysis','proposal:created','bid:viewed','wa:message')
  GROUP BY 1 ORDER BY 3 DESC LIMIT 12`;
console.log(JSON.stringify(uso, null, 2));
await prisma.$disconnect();

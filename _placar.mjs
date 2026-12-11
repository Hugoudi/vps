import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const hoje = new Date(); hoje.setUTCHours(0,0,0,0);

const ev = await prisma.$queryRaw`
  SELECT event, count(*)::int n FROM "FunnelEvent" WHERE "createdAt">=${hoje}
  AND event IN ('email:sent','email:delivered','email:opened','email:clicked','email:bounced',
    'convite:viewed','signup:start','signup:complete','signup:abandoned','trial:started',
    'onboarding:started','onboarding:completed','onboarding:radar_configured',
    'checkout:started','checkout:completed','checkout:viewed','checkout:abandoned',
    'checkout_recovery:sent','payment:completed','ai:analysis','bid:viewed')
  GROUP BY 1 ORDER BY 2 DESC`;

const orgsBF = await prisma.organization.findMany({
  where: { bfPromo: true },
  select: { name: true, status: true, plan: true, createdAt: true, user: { select: { email: true } } },
  orderBy: { createdAt: "desc" }, take: 10,
});

// orgs ativas hoje e status de assinatura
const ativas = await prisma.organization.count({ where: { createdAt: { gte: hoje }, status: { in: ["TRIAL","ACTIVE"] } } });
const paid = await prisma.organization.count({ where: { status: "ACTIVE" } });

console.log(JSON.stringify({ funilHoje: ev, bfPromoOrgsTotal: orgsBF, bfDetalhes: orgsBF.slice(0,5), orgsNovasAtivas: ativas, orgsPagantesTotal: paid }, null, 2));
await prisma.$disconnect();

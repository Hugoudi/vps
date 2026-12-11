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
console.log(JSON.stringify(ev, null, 1));
await prisma.$disconnect();

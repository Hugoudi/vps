import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const ini = new Date(); ini.setHours(0,0,0,0);
const ev = await prisma.$queryRawUnsafe(`
  SELECT e.event, o.name, e."createdAt" FROM "FunnelEvent" e
  LEFT JOIN "Organization" o ON o.id = e."organizationId"
  WHERE e."createdAt" >= $1 AND e.event IN
  ('app:bid_view','app:feature_used','onboarding:radar_configured','onboarding:completed','checkout:viewed','checkout_recovery:sent','wa_sales:retomada','trial_email:day1','app:page_view')
  ORDER BY e."createdAt"`, ini);
for (const r of ev) console.log(r.createdAt.toISOString().slice(11,16), r.event.padEnd(30), (r.name||'').slice(0,35));
const bids = await prisma.$queryRawUnsafe('SELECT count(*)::int c FROM "Bid" WHERE "createdAt">=$1', ini);
const props = await prisma.$queryRawUnsafe('SELECT count(*)::int c FROM "Proposal" WHERE "createdAt">=$1', ini);
console.log('bids hoje:', bids[0].c, '| propostas hoje:', props[0].c);
await prisma.$disconnect();

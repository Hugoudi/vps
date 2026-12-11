import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const ini = new Date(); ini.setHours(0,0,0,0);
// Proposal liga via bid?
const pc = await prisma.$queryRawUnsafe(`SELECT column_name FROM information_schema.columns WHERE table_name='Proposal'`);
console.log('Proposal cols:', pc.map(x=>x.column_name).join(','));
const orgs = await prisma.$queryRawUnsafe(`SELECT id,name,"createdAt" FROM "Organization" WHERE "createdAt">=$1 ORDER BY "createdAt"`, ini);
for (const o of orgs) {
  const ev = await prisma.$queryRawUnsafe(`SELECT event, count(*)::int c, max("createdAt") last FROM "FunnelEvent" WHERE "organizationId"=$1 AND "createdAt">=$2 GROUP BY 1 ORDER BY 3 DESC`, o.id, ini);
  const bids = await prisma.$queryRawUnsafe(`SELECT count(*)::int c FROM "Bid" WHERE "organizationId"=$1`, o.id);
  console.log('\n===', o.name.slice(0,40), '| signup', o.createdAt.toISOString().slice(11,16), '| bids:', bids[0].c);
  for (const e of ev) console.log('  ', e.event.padEnd(30), 'x'+e.c, 'last', e.last.toISOString().slice(11,16));
}
await prisma.$disconnect();

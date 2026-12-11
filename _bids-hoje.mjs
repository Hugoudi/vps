import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const ini = new Date(); ini.setHours(0,0,0,0);
const orgs = await prisma.$queryRawUnsafe(`SELECT id,name,"createdAt" FROM "Organization" WHERE "createdAt">=$1 ORDER BY "createdAt"`, ini);
for (const o of orgs) {
  const bids = await prisma.$queryRawUnsafe(`SELECT id,title,"bidStatus","createdAt","updatedAt","licitacaoId" FROM "Bid" WHERE "organizationId"=$1 ORDER BY "createdAt"`, o.id);
  const props = await prisma.$queryRawUnsafe(`SELECT p.id,p.status,p."createdAt",b.title FROM "Proposal" p JOIN "Bid" b ON b.id=p."bidId" WHERE b."organizationId"=$1`, o.id);
  console.log('\n===', o.name.slice(0,38));
  for (const b of bids) console.log('  bid:', b.createdAt.toISOString().slice(11,16), '| upd:', b.updatedAt.toISOString().slice(11,16), '|', b.bidStatus, '| lic:', !!b.licitacaoId, '|', (b.title||'').slice(0,55));
  for (const p of props) console.log('  PROP:', p.createdAt.toISOString().slice(11,16), p.status, '|', (p.title||'').slice(0,50));
}
await prisma.$disconnect();

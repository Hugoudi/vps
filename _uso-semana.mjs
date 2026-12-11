import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const ini = new Date(); ini.setDate(ini.getDate()-7);
// eventos de produto por org
const ev = await prisma.$queryRawUnsafe(`
  SELECT "organizationId" org, event, count(*)::int c, max("createdAt") ult
  FROM "FunnelEvent"
  WHERE "createdAt" >= $1 AND "organizationId" IS NOT NULL
    AND (event LIKE 'app:%' OR event LIKE 'onboarding:%' OR event LIKE 'trial:%' OR event LIKE 'ai%' OR event LIKE 'proposal%' OR event LIKE 'radar%')
  GROUP BY 1,2 ORDER BY 1,2`, ini);
const porOrg = {};
for (const r of ev) { (porOrg[r.org] ??= { nome:null, eventos:{} })[r.eventos?0:0]; }
const orgIds = [...new Set(ev.map(r=>r.org))];
const orgs = await prisma.organization.findMany({ where:{ id:{in:orgIds} }, select:{id:true,name:true,status:true,createdAt:true} });
const nome = Object.fromEntries(orgs.map(o=>[o.id,o.name]));
for (const r of ev) {
  const o = porOrg[r.org] ??= {};
  o[r.event] = (o[r.event]??0)+1;
}
for (const [org, evs] of Object.entries(porOrg)) {
  const meta = orgs.find(o=>o.id===org);
  console.log(`\n${nome[org] ?? org} [${meta?.status}] desde ${meta?.createdAt.toISOString().slice(0,10)}`);
  console.log('  ', JSON.stringify(evs));
}
// totais por tipo de evento na semana
const tot = {};
for (const r of ev) tot[r.event]=(tot[r.event]??0)+r.c;
console.log('\n=== TOTAIS 7d ==='); console.table(tot);
await prisma.$disconnect();

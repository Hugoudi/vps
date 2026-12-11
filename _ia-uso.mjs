import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const total = await prisma.aiUsageLog.count();
console.log("aiUsageLog total:", total);
const porOrg = await prisma.aiUsageLog.groupBy({ by:["organizationId"], _count:{ organizationId:true }, orderBy:{ _count:{ organizationId:"desc" } }, take:15 });
const orgs = await prisma.organization.findMany({ where:{ id:{ in:porOrg.map(p=>p.organizationId) } }, select:{ id:true, name:true, status:true } });
const om = new Map(orgs.map(o=>[o.id,o]));
for(const p of porOrg){ const o=om.get(p.organizationId); console.log(` ${p._count.organizationId} usos | ${o?.name?.slice(0,40)} | ${o?.status}`); }
// uso por dia últimos 14d
const evs = await prisma.aiUsageLog.findMany({ where:{ createdAt:{ gte:new Date(Date.now()-14*864e5) } }, select:{ createdAt:true, organizationId:true }, orderBy:{ createdAt:"asc" } });
const porDia={};
for(const e of evs){ const d=e.createdAt.toISOString().slice(5,10); porDia[d]=(porDia[d]||0)+1; }
console.log("\nuso por dia (14d):", porDia);
await prisma.$disconnect();

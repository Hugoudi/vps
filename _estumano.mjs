import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const orgs = await prisma.organization.findMany({
  where: { name: { contains: "ESTUMANO", mode: "insensitive" } },
  select: { id:true, name:true, status:true, createdAt:true, trialEndsAt:true,
    user:{ select:{ name:true, email:true, whatsappNumber:true, isActive:true, createdAt:true } } },
});
console.log("orgs:", JSON.stringify(orgs,null,1));
for(const o of orgs){
  const evs = await prisma.funnelEvent.findMany({
    where:{ organizationId:o.id }, select:{ event:true, createdAt:true, data:true }, orderBy:{ createdAt:"desc" }, take:30 });
  console.log(`\n=== ${o.name} — ${evs.length} eventos recentes`);
  for(const e of evs) console.log(` ${e.createdAt.toISOString().slice(5,16)} ${e.event} ${JSON.stringify(e.data??{}).slice(0,80)}`);
}
await prisma.$disconnect();

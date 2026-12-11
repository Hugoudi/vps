import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const journeys = await prisma.whatsJourney.findMany({
  select: { organizationId:true, createdAt:true, status:true,
    organization:{ select:{ name:true, status:true, trialEndsAt:true, createdAt:true,
      user:{ select:{ name:true, email:true, whatsappNumber:true, isActive:true, createdAt:true } } } },
    messages:{ select:{ sentAt:true } } } });
console.log("orgs contatadas pelo Gabriel:", journeys.length);
for(const j of journeys.sort((a,b)=>a.createdAt-b.createdAt)){
  const o=j.organization, u=o.user?.[0];
  const msgs=j.messages.filter(m=>m.sentAt).length;
  console.log(`${j.createdAt.toISOString().slice(0,10)} | ${o.name?.slice(0,32).padEnd(32)} | org:${o.status} trial:${o.trialEndsAt?.toISOString().slice(0,10)??"-"} | user:${u?.isActive?"ativo":"INATIVO"} zap:${u?.whatsappNumber?"sim":"não"} | msgs:${msgs}`);
}
// leads de vendas também
const leads = await prisma.waSalesLead.findMany({ select:{ organizationId:true, numero:true, stage:true, createdAt:true,
  organization:{ select:{ name:true, status:true, user:{ select:{ name:true, whatsappNumber:true, isActive:true } } } } } });
console.log("\nSales leads:");
for(const l of leads){ const o=l.organization,u=o.user?.[0];
  console.log(`${l.createdAt.toISOString().slice(0,10)} | ${o.name?.slice(0,32)} | org:${o.status} | stage:${l.stage} | user:${u?.name?.slice(0,20)} ativo:${u?.isActive} zap:${l.numero||"-"}`); }
await prisma.$disconnect();

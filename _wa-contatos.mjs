import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
// Jornadas criadas e mensagens enviadas
const journeys = await prisma.whatsJourney.findMany({
  select: { id:true, organizationId:true, userId:true, status:true, createdAt:true, messages:{ select:{ sentAt:true, kind:true } } },
});
console.log("WhatsJourney total:", journeys.length);
let msgs=0, sent=0;
for(const j of journeys){ msgs+=j.messages.length; sent+=j.messages.filter(m=>m.sentAt).length; }
console.log("mensagens enfileiradas:", msgs, "| com sentAt:", sent);
// Sales leads
const leads = await prisma.waSalesLead.findMany({ select:{ organizationId:true, numero:true, stage:true, createdAt:true, lastInboundAt:true, handoffAt:true } });
console.log("\nWaSalesLead total:", leads.length);
// cruza com orgs
const orgIds = [...new Set([...journeys.map(j=>j.organizationId), ...leads.map(l=>l.organizationId)])];
const orgs = await prisma.organization.findMany({ where:{ id:{ in:orgIds } }, select:{ id:true, status:true, trialEndsAt:true, createdAt:true, user:{ select:{ id:true, name:true, email:true, whatsappNumber:true, createdAt:true } } } });
const orgMap = new Map(orgs.map(o=>[o.id,o]));
// orgs sem nenhum user? impossível (relation), mas checa user.createdAt vs contato
for(const l of leads.slice(0,50)){
  const o = orgMap.get(l.organizationId);
  const u = o?.user?.[0];
  console.log(`lead ${l.organizationId.slice(0,8)} | org:${o?.status} criada:${o?.createdAt?.toISOString().slice(0,10)} | user:${u?.name?.slice(0,25)} zap:${l.numero||u?.whatsappNumber||"-"} | stage:${l.stage}`);
}
// jornadas sem lead e vice-versa
const jSet = new Set(journeys.map(j=>j.organizationId));
const lSet = new Set(leads.map(l=>l.organizationId));
console.log("\njourneys sem salesLead:", [...jSet].filter(x=>!lSet.has(x)).length);
console.log("salesLeads sem journey:", [...lSet].filter(x=>!jSet.has(x)).length);
await prisma.$disconnect();

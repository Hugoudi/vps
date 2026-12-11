import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
// jornadas com resposta
const journeys = await prisma.whatsJourney.findMany({
  where: { OR: [{ repliedAt: { not: null } }, { outcome: { not: null } }] },
  select: { organizationId:true, repliedAt:true, outcome:true, lastMsgAt:true,
    organization:{ select:{ name:true, status:true, user:{ select:{ name:true } } } },
    messages:{ select:{ kind:true, sentAt:true, text:true }, orderBy:{ sentAt:"asc" } } },
});
console.log("jornadas com repliedAt/outcome:", journeys.length);
for(const j of journeys){
  console.log(`\n=== ${j.organization.name} (${j.organization.status}) replied:${j.repliedAt} outcome:${j.outcome}`);
  for(const m of j.messages) console.log(`  [${m.kind}] ${m.sentAt?.toISOString().slice(0,16)} ${m.text?.slice(0,90)}`);
}
// sales leads com inbound
const leads = await prisma.waSalesLead.findMany({
  where: { OR: [{ lastInboundAt: { not: null } }, { NOT: { history: { equals: "[]" } } }] },
  select: { organizationId:true, numero:true, stage:true, temperatura:true, score:true, lastInboundAt:true, handoffAt:true, resumo:true, history:true,
    organization:{ select:{ name:true, status:true } } },
});
console.log("\n\nsales leads com conversa:", leads.length);
for(const l of leads){
  const hist = Array.isArray(l.history) ? l.history : JSON.parse(l.history||"[]");
  const inbound = hist.filter(h=>h.r==="u");
  console.log(`\n=== ${l.organization.name} | ${l.stage}/${l.temperatura} score:${l.score} | inbound msgs:${inbound.length} | last:${l.lastInboundAt}`);
  console.log("resumo:", l.resumo);
  for(const h of hist.slice(-6)) console.log(`  [${h.r}] ${new Date(h.at).toISOString().slice(0,16)} ${String(h.t).slice(0,100)}`);
}
await prisma.$disconnect();

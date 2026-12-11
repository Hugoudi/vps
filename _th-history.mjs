import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const lead = await prisma.waSalesLead.findFirst({
  where: { organization: { name: { contains: "TH PRESTACAO" } } },
  select: { stage:true, temperatura:true, score:true, bant:true, dores:true, objecoes:true, history:true, resumo:true, handoffAt:true, handoffReason:true, lastInboundAt:true },
});
const hist = Array.isArray(lead.history) ? lead.history : JSON.parse(lead.history||"[]");
console.log("stage:",lead.stage,"| temp:",lead.temperatura,"| score:",lead.score,"| handoff:",lead.handoffAt, lead.handoffReason);
console.log("bant:",JSON.stringify(lead.bant),"dores:",JSON.stringify(lead.dores),"objecoes:",JSON.stringify(lead.objecoes));
console.log("--- histórico completo ("+hist.length+" turnos) ---");
for(const h of hist) console.log(`[${h.r}] ${new Date(h.at).toISOString().slice(0,16)} ${h.t}`);
await prisma.$disconnect();

import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
// todos os tipos de mensagem de jornada
const kinds = await prisma.whatsJourneyMessage.groupBy({ by:["kind"], _count:{ kind:true } });
console.log("kinds WhatsJourneyMessage:", kinds);
// mensagens com kind reply/nudge/etc — textos completos
const replies = await prisma.whatsJourneyMessage.findMany({
  where: { kind: { notIn: ["step"] } },
  select: { kind:true, text:true, sentAt:true, journey:{ select:{ organization:{ select:{ name:true } } } } },
  orderBy:{ sentAt:"asc" },
});
console.log("\nmensagens não-step:", replies.length);
for(const r of replies) console.log(`[${r.kind}] ${r.journey.organization.name?.slice(0,25)} ${r.sentAt?.toISOString().slice(0,16)}: ${r.text?.slice(0,110)}`);
// eventos de funil wa_*
const evs = await prisma.funnelEvent.groupBy({ by:["event"], where:{ event:{ contains:"wa" }, createdAt:{ gte:new Date(Date.now()-60*864e5) } }, _count:{ event:true } });
console.log("\neventos wa_* (60d):", evs);
await prisma.$disconnect();

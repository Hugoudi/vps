import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
for (const min of [5,15,30,60]) {
  const since = new Date(Date.now()-min*60000);
  const evs = await prisma.funnelEvent.findMany({
    where: { createdAt:{ gte:since}, event:{ in:["app:page_view","welcome:step_viewed","onboarding:step","tawk:identified","page_view"] } },
    select:{ userId:true, organizationId:true, email:true, sessionId:true, event:true },
  });
  const users = new Set(evs.map(e=>e.userId||e.email||e.sessionId||e.organizationId).filter(Boolean));
  const anon = evs.filter(e=>!e.userId&&!e.email&&!e.sessionId&&!e.organizationId).length;
  console.log(`${min}min: ${evs.length} eventos · ${users.size} identificados · ${anon} anônimos`);
}
// detalhe dos últimos 30min
const recentes = await prisma.funnelEvent.findMany({
  where:{ createdAt:{ gte:new Date(Date.now()-30*60000) } },
  select:{ event:true, userId:true, email:true, organization:{select:{name:true}}, createdAt:true },
  orderBy:{ createdAt:"desc" }, take:40,
});
console.log("\núltimos 30min:");
const seen=new Set();
for(const e of recentes){
  const k=e.userId||e.email||"anon";
  if(seen.has(k)&&e.event==="app:page_view")continue; seen.add(k);
  console.log(` ${e.createdAt.toISOString().slice(11,16)} ${e.event} ${e.organization?.name?.slice(0,28)??e.email??"anon"}`);
}
await prisma.$disconnect();

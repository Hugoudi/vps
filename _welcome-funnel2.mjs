import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const evs = await prisma.funnelEvent.findMany({
  where: { event: { in: ["welcome:step_viewed","onboarding:setup","onboarding:complete","signup:complete"] }, createdAt: { gte: new Date(Date.now()-14*864e5) } },
  select: { event: true, organizationId: true, userId: true, email: true, data: true, createdAt: true },
  orderBy: { createdAt: "asc" },
});
const byUser = {};
for (const e of evs) {
  const k = e.userId ?? e.email ?? e.organizationId ?? "anon";
  byUser[k] ??= { org:e.organizationId, steps:[], setup:false, complete:false, signup:false };
  if (e.event==="signup:complete") byUser[k].signup=true;
  if (e.event==="onboarding:setup") byUser[k].setup=true;
  if (e.event==="onboarding:complete") byUser[k].complete=true;
  if (e.event==="welcome:step_viewed") byUser[k].steps.push(Number((e.data||{}).step));
}
const users = Object.entries(byUser);
console.log("usuários com eventos welcome/setup (14d):", users.length);
const dist={}; let completaram=0;
for(const [k,v] of users){
  const max=Math.max(0,...v.steps.filter(n=>!isNaN(n)));
  dist[max]=(dist[max]||0)+1;
  if(v.complete)completaram++;
}
console.log("maior passo visto → nº usuários:",dist);
console.log("onboarding:complete:",completaram);
// quem viu passo 1 mas não passou do 1
const stuck=[];
for(const [k,v] of users){
  const max=Math.max(0,...v.steps.filter(n=>!isNaN(n)));
  if(v.steps.length && max<=1) stuck.push({k:k.slice(0,10),setup:v.setup,complete:v.complete});
}
console.log("viram passo1 e não avançaram:",stuck.length, stuck.slice(0,10));
await prisma.$disconnect();

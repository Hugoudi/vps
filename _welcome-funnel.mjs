import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const evs = await prisma.funnelEvent.findMany({
  where: { event: { in: ["welcome:step_viewed","onboarding:setup","onboarding:complete","signup:complete"] }, createdAt: { gte: new Date(Date.now()-7*864e5) } },
  select: { event: true, organizationId: true, userId: true, data: true, createdAt: true },
  orderBy: { createdAt: "asc" },
});
const byOrg = {};
for (const e of evs) {
  const k = e.organizationId ?? e.userId ?? "anon";
  byOrg[k] ??= { signup:false, setup:false, complete:false, steps:{} };
  if (e.event==="signup:complete") byOrg[k].signup=true;
  if (e.event==="onboarding:setup") byOrg[k].setup=true;
  if (e.event==="onboarding:complete") byOrg[k].complete=true;
  if (e.event==="welcome:step_viewed") {
    const d = e.data||{};
    const s = String(d.step ?? d.stepNumber ?? "?");
    byOrg[k].steps[s]=(byOrg[k].steps[s]||0)+1;
  }
}
const orgs = Object.entries(byOrg);
console.log("orgs/users com eventos welcome (7d):", orgs.length);
let saw1=0, saw2=0, completed=0;
const dist={};
for (const [k,v] of orgs){
  const steps=Object.keys(v.steps).map(Number).filter(n=>!isNaN(n));
  const maxStep=Math.max(0,...steps);
  if(steps.includes(1))saw1++;
  if(steps.some(s=>s>=2))saw2++;
  if(v.complete)completed++;
  dist[maxStep]=(dist[maxStep]||0)+1;
}
console.log({ viramPasso1:saw1, avancaramAtePasso2:saw2, completaramOnboarding:completed });
console.log("maior passo visto (step:maxCount):",dist);
// top abandonos detalhados
for(const [k,v] of orgs){
  const steps=Object.keys(v.steps).map(Number).filter(n=>!isNaN(n));
  const maxStep=Math.max(0,...steps);
  if(maxStep<=1) console.log("PAROU no passo",maxStep,"| setup:",v.setup,"| complete:",v.complete,"| org:",k.slice(0,8));
}
await prisma.$disconnect();

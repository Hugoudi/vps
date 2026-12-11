import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const since = new Date("2026-09-01");
const evs = await prisma.funnelEvent.findMany({
  where: { event: { in: ["email:clicked","email:sent","email:delivered","email:opened","convite:viewed","convite:card_clicked","signup:start","signup:complete"] }, createdAt: { gte: since } },
  select: { event: true, data: true, createdAt: true, email: true },
  orderBy: { createdAt: "asc" },
});
const counts = {};
const clickUrls = {};
for (const e of evs) {
  counts[e.event] = (counts[e.event]||0)+1;
  if (e.event==="email:clicked") {
    const u = (e.data&&(e.data.url||e.data.link||e.data.href)) || JSON.stringify(e.data||{}).slice(0,120);
    clickUrls[u]=(clickUrls[u]||0)+1;
  }
}
console.log("EVENTOS desde 01/09:", counts);
console.log("\nDESTINOS DOS CLIQUES (top 20):");
Object.entries(clickUrls).sort((a,b)=>b[1]-a[1]).slice(0,20).forEach(([u,c])=>console.log(c, u));
await prisma.$disconnect();

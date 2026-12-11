import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const evs = await prisma.funnelEvent.findMany({
  where: { event: { startsWith: "wa_sales" }, createdAt: { gte: new Date(Date.now()-60*864e5) } },
  select: { event:true, organizationId:true, data:true, createdAt:true,
    organization:{ select:{ name:true, status:true } } },
  orderBy:{ createdAt:"asc" },
});
for(const e of evs){
  console.log(`${e.createdAt.toISOString().slice(0,16)} | ${e.event} | ${e.organization?.name?.slice(0,30)??"-"} | ${JSON.stringify(e.data).slice(0,140)}`);
}
await prisma.$disconnect();

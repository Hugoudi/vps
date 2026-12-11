import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const rows = await prisma.funnelEvent.groupBy({ by:["event"], where:{ createdAt:{ gte:new Date(Date.now()-7*864e5) }, event:{ contains:"welcome" } }, _count:{ event:true } });
console.log(rows);
const sample = await prisma.funnelEvent.findMany({ where:{ event:{ contains:"welcome" }, createdAt:{ gte:new Date(Date.now()-7*864e5) } }, select:{event:true,data:true,createdAt:true}, orderBy:{createdAt:"desc"}, take:10 });
for(const s of sample) console.log(s.event, JSON.stringify(s.data));
await prisma.$disconnect();

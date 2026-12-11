import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
for (const dias of [1,3,7]) {
  const since = new Date(Date.now()-dias*864e5);
  const g = await prisma.funnelEvent.groupBy({ by:["event"], where:{ event:{ startsWith:"email:" }, createdAt:{ gte:since } }, _count:{ event:true } });
  const m = Object.fromEntries(g.map(x=>[x.event,x._count.event]));
  const sent=m["email:sent"]||0, del=m["email:delivered"]||0;
  console.log(`últimos ${dias}d: sent=${sent} delivered=${del} opened=${m["email:opened"]||0} clicked=${m["email:clicked"]||0} bounce-ish=${sent-del}`);
}
const optouts = await prisma.emailOptOut.groupBy({ by:["source"], _count:{ source:true } });
console.log("\nEmailOptOut por source:", optouts);
const recentes = await prisma.emailOptOut.count({ where:{ createdAt:{ gte:new Date(Date.now()-7*864e5) } } });
console.log("opt-outs últimos 7d:", recentes);
await prisma.$disconnect();

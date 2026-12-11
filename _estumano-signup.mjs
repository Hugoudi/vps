import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const evs = await prisma.funnelEvent.findMany({
  where: { OR: [ { email: { contains: "licitacoesle2021" } }, { data: { path: ["email"], string_contains: "licitacoesle2021" } } ] },
  select: { event:true, createdAt:true, data:true, stage:true },
  orderBy:{ createdAt:"asc" },
}).catch(async ()=> await prisma.funnelEvent.findMany({ where:{ email:{ contains:"licitacoesle2021" } }, select:{ event:true, createdAt:true, data:true }, orderBy:{ createdAt:"asc" } }));
for(const e of evs) console.log(`${e.createdAt.toISOString().slice(5,16)} ${e.event} ${JSON.stringify(e.data??{}).slice(0,110)}`);
// também procura signup com esse email em User/ProspectEmail
const u = await prisma.user.findFirst({ where:{ email:{ contains:"licitacoesle2021" } }, select:{ email:true, createdAt:true, organizationId:true } });
console.log("\nuser:", u);
await prisma.$disconnect();

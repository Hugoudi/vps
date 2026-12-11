import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const rows = await prisma.pncpContratoCache.findMany({
  where: { cnpjFornecedor: "41452284000134" },
  select: { numeroControlePNCP:true, emailProspeccaoEnviadoEm:true, objeto:true, valorGlobal:true, dataPublicacao:true },
  orderBy:{ dataPublicacao:"desc" },
});
console.log("contratos no cache:", rows.length);
let enviados=0;
for(const r of rows){ if(r.emailProspeccaoEnviadoEm) enviados++; }
console.log("com emailProspeccao enviado:", enviados);
for(const r of rows.slice(0,8)) console.log(` ${r.dataPublicacao?.toISOString?.().slice(0,10)} envio:${r.emailProspeccaoEnviadoEm?.toISOString?.().slice(0,10)??"-"} ${r.objeto?.slice(0,60)} R$${r.valorGlobal}`);
// eventos de funil com esse email
const evs = await prisma.funnelEvent.findMany({ where:{ email:{ contains:"licitacoesle2021" } }, select:{ event:true, createdAt:true, data:true }, orderBy:{ createdAt:"desc" }, take:15 });
console.log("\neventos funil p/ licitacoesle2021@gmail.com:", evs.length);
for(const e of evs) console.log(` ${e.createdAt.toISOString().slice(5,16)} ${e.event} ${JSON.stringify(e.data??{}).slice(0,90)}`);
await prisma.$disconnect();

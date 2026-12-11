import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const hoje = new Date(); hoje.setUTCHours(0,0,0,0);
const [envios, seqNovas, ev] = await Promise.all([
  prisma.pncpContratoCache.count({ where: { emailProspeccaoEnviadoEm: { gte: hoje } } }),
  prisma.outreachSequence.count({ where: { createdAt: { gte: hoje } } }),
  prisma.funnelEvent.groupBy({ by: ["event"], _count: true, where: { createdAt: { gte: hoje }, event: { in: ["email:sent","email:delivered","email:opened","email:clicked","email:bounced","email:complained"] } } }),
]);
console.log(JSON.stringify({ linhasMarcadasHoje: envios, sequenciasNovas_disparosReais: seqNovas, funilHoje: ev.map(e=>`${e.event}:${e._count}`) }, null, 2));
await prisma.$disconnect();

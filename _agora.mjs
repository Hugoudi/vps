import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const ult = await prisma.pncpContratoCache.findFirst({
  where: { emailProspeccaoEnviadoEm: { not: null } },
  orderBy: { emailProspeccaoEnviadoEm: "desc" },
  select: { emailProspeccaoEnviadoEm: true, emailFornecedor: true },
});
const hoje = new Date(); hoje.setUTCHours(0,0,0,0);
const sent = await prisma.funnelEvent.count({ where: { event: "email:sent", createdAt: { gte: hoje } } });
const ult30 = await prisma.funnelEvent.count({ where: { event: "email:sent", createdAt: { gte: new Date(Date.now()-1800000) } } });
console.log(JSON.stringify({ ultimoEnvio: ult, sentHoje: sent, sentUltimos30min: ult30 }, null, 2));
await prisma.$disconnect();

import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const h = new Date(Date.now() - 2*3600_000);
const n = await prisma.pncpContratoCache.count({ where: { emailProspeccaoEnviadoEm: { gte: h } } });
const ult = await prisma.pncpContratoCache.findMany({ where: { emailProspeccaoEnviadoEm: { gte: h } }, orderBy: { emailProspeccaoEnviadoEm: "desc" }, take: 5, select: { emailFornecedor: true, emailProspeccaoEnviadoEm: true } });
const seq = await prisma.outreachSequence.count({ where: { createdAt: { gte: h } } });
console.log(JSON.stringify({ enviadosUltimas2h: n, sequencesNovas: seq, ultimos: ult }, null, 2));
await prisma.$disconnect();

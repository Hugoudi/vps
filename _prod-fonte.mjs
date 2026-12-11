import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

const pend = {
  cnpjFornecedor: { not: null },
  emailProspeccaoEnviadoEm: null,
};
const [semEmail, semEmailEnrichedNull, semEmailNov, total, optPorFonte, unvAntigos] = await Promise.all([
  prisma.pncpContratoCache.count({ where: { ...pend, emailFornecedor: null, pdfEmailExtraido: null } }),
  // ainda não enriquecidos (enrichedAt null) → candidatos a enrich
  prisma.pncpContratoCache.count({ where: { ...pend, emailFornecedor: null, pdfEmailExtraido: null, enrichedAt: null } }),
  prisma.pncpContratoCache.count({ where: { ...pend, emailFornecedor: null, pdfEmailExtraido: null, dataPublicacao: { gte: new Date("2026-11-01") } } }),
  prisma.pncpContratoCache.count(),
  prisma.emailOptOut.groupBy({ by: ["source"], _count: true }),
  prisma.emailOptOut.count({ where: { source: "unverifiable" } }),
]);
console.log(JSON.stringify({
  pendentesSemEmail: semEmail,
  semEmailNuncaEnriquecidos: semEmailEnrichedNull,
  semEmailDeNovembro: semEmailNov,
  totalCache: total,
  optOutsPorFonte: optPorFonte.map(o => `${o.source}: ${o._count}`),
  unverifiableRevalidaveis: unvAntigos,
}, null, 2));
await prisma.$disconnect();

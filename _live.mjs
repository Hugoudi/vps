import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const r = await prisma.$queryRaw`
  SELECT count(*) FILTER (WHERE "enrichedAt" >= now() - interval '1 hour')::int as ultima_hora,
         count(*) FILTER (WHERE "enrichedAt" >= now() - interval '10 minutes')::int as ultimos_10min,
         count(*) FILTER (WHERE "enrichedAt" >= '2026-11-19')::int as hoje,
         count(*) FILTER (WHERE "emailFornecedor" IS NOT NULL AND "enrichedAt" >= '2026-11-19')::int as hoje_com_email
  FROM "PncpContratoCache"`;
const novos = await prisma.pncpContratoCache.findMany({
  where: { enrichedAt: { gte: new Date(Date.now() - 3600000) }, emailFornecedor: { not: null } },
  select: { emailFornecedor: true, enrichedAt: true, nomeFornecedor: true },
  orderBy: { enrichedAt: "desc" }, take: 8,
});
console.log(JSON.stringify({ ...r[0], ultimosNovos: novos }, null, 2));
await prisma.$disconnect();

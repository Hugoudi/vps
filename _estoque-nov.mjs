import "dotenv/config"; import dotenv from "dotenv"; dotenv.config({ path: ".env.local" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

// últimas linhas que GANHARAM email (enrich ou pdf) em novembro
const porDiaEnrich = await prisma.$queryRaw`
  SELECT d::date as dia, count(*)::int as n FROM (
    SELECT "enrichedAt"::date as d FROM "PncpContratoCache" WHERE "enrichedAt" >= '2026-11-01' AND "emailFornecedor" IS NOT NULL
    UNION ALL
    SELECT "pdfParsedAt"::date FROM "PncpContratoCache" WHERE "pdfParsedAt" >= '2026-11-01' AND "pdfEmailExtraido" IS NOT NULL
  ) x GROUP BY 1 ORDER BY 1 DESC LIMIT 20`;

const ultimoEnrich = await prisma.pncpContratoCache.findFirst({
  where: { emailFornecedor: { not: null }, enrichedAt: { not: null } },
  orderBy: { enrichedAt: "desc" },
  select: { enrichedAt: true, emailFornecedor: true },
});
const ultimoPdf = await prisma.pncpContratoCache.findFirst({
  where: { pdfEmailExtraido: { not: null }, pdfParsedAt: { not: null } },
  orderBy: { pdfParsedAt: "desc" },
  select: { pdfParsedAt: true, pdfEmailExtraido: true },
});
const ultimoContrato = await prisma.pncpContratoCache.findFirst({
  orderBy: { createdAt: "desc" },
  select: { createdAt: true, dataPublicacao: true },
});
console.log(JSON.stringify({ ultimoEnrich, ultimoPdf, ultimoContratoSincronizado: ultimoContrato, porDia: porDiaEnrich }, null, 2));
await prisma.$disconnect();

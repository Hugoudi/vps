require('dotenv').config({ path: '.env.vercel-prod' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  // CNPJs de 01/10 sem email na linha do dia
  const r = await p.$queryRawUnsafe(`
    WITH sem AS (
      SELECT DISTINCT "cnpjFornecedor" cnpj FROM "PncpContratoCache"
      WHERE "dataPublicacao"::date='2026-10-01' AND "cnpjFornecedor" is not null
        AND "emailFornecedor" is null AND "pdfEmailExtraido" is null
    ),
    comHist AS (
      SELECT DISTINCT s.cnpj FROM sem s
      WHERE EXISTS (
        SELECT 1 FROM "PncpContratoCache" h
        WHERE h."cnpjFornecedor" = s.cnpj
          AND (h."emailFornecedor" is not null OR h."pdfEmailExtraido" is not null)
      )
    )
    SELECT (SELECT count(*)::int FROM sem) total_sem_email,
           (SELECT count(*)::int FROM comHist) com_email_historico`);
  console.log(JSON.stringify(r[0]));

  // tier dos sem-email
  const t = await p.$queryRawUnsafe(`
    SELECT coalesce("prospeccaoTier",'--') tier, count(distinct "cnpjFornecedor")::int cnpjs
    FROM "PncpContratoCache"
    WHERE "dataPublicacao"::date='2026-10-01' AND "cnpjFornecedor" is not null
      AND "emailFornecedor" is null AND "pdfEmailExtraido" is null
    GROUP BY 1 ORDER BY 1`);
  console.log('tiers sem email:', JSON.stringify(t));
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });

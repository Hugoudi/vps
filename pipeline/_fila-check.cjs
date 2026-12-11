require('dotenv').config({ path: '.env.vercel-prod' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const r = await p.$queryRawUnsafe(`SELECT
    coalesce("prospeccaoTier",'--') as tier,
    count(*)::int as docs,
    count(distinct "cnpjFornecedor")::int as cnpjs
    FROM "PncpContratoCache"
    WHERE "dataPublicacao"::date='2026-10-01'
      AND "emailProspeccaoEnviadoEm" is null
      AND ("emailFornecedor" is not null or "pdfEmailExtraido" is not null)
      AND lower(coalesce("emailFornecedor","pdfEmailExtraido")) NOT IN (SELECT lower(email) FROM "EmailOptOut")
    GROUP BY 1 ORDER BY 1`);
  console.log(JSON.stringify(r));

  // dos CNPJs com email do dia, quantos emails estão suprimidos?
  const sup = await p.$queryRawUnsafe(`SELECT count(distinct lower(coalesce("emailFornecedor","pdfEmailExtraido")))::int as n
    FROM "PncpContratoCache"
    WHERE "dataPublicacao"::date='2026-10-01'
      AND "emailProspeccaoEnviadoEm" is null
      AND ("emailFornecedor" is not null or "pdfEmailExtraido" is not null)
      AND lower(coalesce("emailFornecedor","pdfEmailExtraido")) IN (SELECT lower(email) FROM "EmailOptOut")`);
  console.log('suprimidos:', JSON.stringify(sup));
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });

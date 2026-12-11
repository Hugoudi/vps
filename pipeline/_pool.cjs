require('dotenv').config({ path: '.env.vercel-prod' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  for (const d of ['2026-09-30','2026-09-29','2026-10-01']) {
    const r = await p.$queryRawUnsafe(`SELECT count(distinct lower(coalesce("emailFornecedor","pdfEmailExtraido")))::int as unicos
      FROM "PncpContratoCache"
      WHERE "dataPublicacao"::date='${d}'
        AND "emailProspeccaoEnviadoEm" is null
        AND ("emailFornecedor" is not null or "pdfEmailExtraido" is not null)
        AND lower(coalesce("emailFornecedor","pdfEmailExtraido")) NOT IN (SELECT lower(email) FROM "EmailOptOut")`);
    console.log(d, JSON.stringify(r[0]));
  }
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });

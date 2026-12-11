require('dotenv').config({ path: '.env.vercel-prod' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const r = await p.$queryRawUnsafe(`SELECT
    count(*) filter (where "emailProspeccaoEnviadoEm" is not null)::int as enviados,
    count(*) filter (where "emailProspeccaoEnviadoEm" is null
      and ("emailFornecedor" is not null or "pdfEmailExtraido" is not null))::int as pendentes_com_email
    FROM "PncpContratoCache" WHERE "dataPublicacao"::date='2026-10-01'`);
  const ev = await p.$queryRawUnsafe(`SELECT event, count(*)::int n FROM "FunnelEvent"
    WHERE "createdAt" >= now() - interval '30 minutes' AND event LIKE 'email:%' GROUP BY 1`);
  console.log(JSON.stringify(r[0]), JSON.stringify(ev));
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });

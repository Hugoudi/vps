require('dotenv').config({ path: '.env.vercel-prod' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const env = await p.$queryRawUnsafe(`SELECT max("emailProspeccaoEnviadoEm")::text ultimo, count(*)::int n
    FROM "PncpContratoCache" WHERE "emailProspeccaoEnviadoEm" is not null`);
  console.log('ultimo envio marcado:', JSON.stringify(env));
  const ev = await p.$queryRawUnsafe(`SELECT event, count(*)::int n, max("createdAt")::text ult
    FROM "FunnelEvent" WHERE event IN ('email:sent','email:bounced','email:delivered')
    GROUP BY 1`);
  console.log('eventos all-time:', JSON.stringify(ev));
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });

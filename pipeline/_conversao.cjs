require('dotenv').config({ path: '.env.vercel-prod' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  // eventos de fundo de funil — com email no payload
  const ev = await p.$queryRawUnsafe(`
    SELECT event, data->>'email' email, data->>'cnpj' cnpj, "createdAt"::text t
    FROM "FunnelEvent"
    WHERE event IN ('convite:viewed','signup:start','signup:complete','signup:abandoned','trial:started')
      AND "createdAt" >= '2026-09-30'
    ORDER BY "createdAt"`);
  for (const e of ev) console.log(e.t.slice(0,16), e.event.padEnd(18), (e.email||e.cnpj||'?').slice(0,45));
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });

require('dotenv').config({ path: '.env.vercel-prod' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const ev = await p.$queryRawUnsafe(`
    SELECT data FROM "FunnelEvent" WHERE event='convite:viewed' ORDER BY "createdAt" DESC LIMIT 3`);
  for (const e of ev) console.log(JSON.stringify(e.data).slice(0, 400));
  // quem chegou: cruza token → signupToken.data → tipo do doc
  const r = await p.$queryRawUnsafe(`
    SELECT st.data->>'emailForn' email, st.data->>'tipoContrato' tipo,
      st.data->>'valor' valor, st.data->>'orgao' orgao, st."createdAt"::text t, st."usedAt"
    FROM "SignupToken" st WHERE st."createdAt" >= '2026-09-30' ORDER BY st."createdAt" DESC LIMIT 60`);
  console.log('tokens:', r.length);
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });

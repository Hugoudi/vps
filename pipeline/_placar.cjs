require('dotenv').config({ path: '.env.vercel-prod' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const ev = await p.$queryRawUnsafe(`SELECT event, count(*)::int n,
    count(*) filter (where COALESCE(data->>'visitorKind','human')='human')::int humanos
    FROM "FunnelEvent"
    WHERE "createdAt"::date = current_date
      AND event IN ('email:sent','email:delivered','email:bounced','email:opened','email:clicked','convite:viewed','signup:start','signup:complete','signup:abandoned','trial:started')
    GROUP BY 1 ORDER BY 1`);
  console.log(JSON.stringify(ev));
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });

require('dotenv').config({ path: '.env.vercel-prod' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const r = await p.$queryRawUnsafe(`
    SELECT "createdAt"::date::text dia, event, count(*)::int n
    FROM "FunnelEvent"
    WHERE "createdAt"::date IN ('2026-10-01','2026-10-02')
      AND event IN ('email:sent','email:delivered','email:bounced','convite:viewed','signup:start','signup:complete','signup:abandoned','trial:started')
    GROUP BY 1,2 ORDER BY 2,1`);
  const humano = await p.$queryRawUnsafe(`
    SELECT "createdAt"::date::text dia, event, count(*)::int n
    FROM "FunnelEvent"
    WHERE "createdAt"::date IN ('2026-10-01','2026-10-02')
      AND event IN ('email:opened','email:clicked')
      AND COALESCE(data->>'visitorKind','human')='human'
    GROUP BY 1,2 ORDER BY 2,1`);
  console.log(JSON.stringify(r));
  console.log('humanos:', JSON.stringify(humano));
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });

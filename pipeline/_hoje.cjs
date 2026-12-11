require('dotenv').config({ path: '.env.vercel-prod' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const ev = await p.$queryRawUnsafe(`SELECT event, count(*)::int n FROM "FunnelEvent"
    WHERE "createdAt"::date = current_date AND event LIKE 'email:%' GROUP BY 1 ORDER BY 1`);
  console.log('hoje:', JSON.stringify(ev));
  const total = await p.$queryRawUnsafe(`SELECT count(*)::int n FROM "FunnelEvent" WHERE event='email:sent'`);
  console.log('sent all-time:', JSON.stringify(total));
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });

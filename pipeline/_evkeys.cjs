require('dotenv').config({ path: '.env.vercel-prod' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const r = await p.$queryRawUnsafe(`SELECT event, data FROM "FunnelEvent"
    WHERE event IN ('email:opened','email:clicked') ORDER BY "createdAt" DESC LIMIT 3`);
  for (const e of r) console.log(e.event, JSON.stringify(e.data).slice(0,300));
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });

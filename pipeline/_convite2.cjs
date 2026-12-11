require('dotenv').config({ path: '.env.vercel-prod' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  // quem chegou no funil (convite/signup) → token → tipo do doc que atraiu
  const r = await p.$queryRawUnsafe(`
    WITH ev AS (
      SELECT event, data->>'signupToken' tok, "createdAt" t,
             COALESCE(data->>'visitorKind','human') vk
      FROM "FunnelEvent"
      WHERE event IN ('convite:viewed','signup:start','signup:complete','signup:abandoned','trial:started')
        AND "createdAt" >= '2026-09-30' AND data->>'signupToken' is not null
    )
    SELECT ev.event, ev.vk, ev.t::text,
      st.data->>'tipoContrato' tipo, st.data->>'valor' valor,
      left(st.data->>'orgao',30) orgao, st.data->>'emailForn' email
    FROM ev JOIN "SignupToken" st ON st.token = ev.tok
    ORDER BY ev.t`);
  for (const e of r) console.log(
    e.t.slice(5,16), e.event.padEnd(17), e.vk.padEnd(6),
    (e.tipo||'?').padEnd(22), (e.email||'?').slice(0,40));
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });

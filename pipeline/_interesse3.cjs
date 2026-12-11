require('dotenv').config({ path: '.env.vercel-prod' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const r = await p.$queryRawUnsafe(`
    WITH sent AS (
      SELECT data->>'messageId' mid, data->>'email' email, data->>'subject' subj, "createdAt"
      FROM "FunnelEvent" WHERE event='email:sent' AND "createdAt">='2026-09-30'
    ),
    ev AS (
      SELECT data->>'messageId' mid, event FROM "FunnelEvent"
      WHERE event IN ('email:opened','email:clicked')
        AND COALESCE(data->>'visitorKind','human')='human'
    )
    SELECT CASE WHEN s.subj ILIKE '%empenho%' THEN 'EMPENHO'
           WHEN s.subj ILIKE '%ata de registro%' THEN 'ATA'
           WHEN s.subj ILIKE '%registros publicados%' THEN 'MULTI-DOC'
           WHEN s.subj ILIKE '%vence em%' THEN 'VENCENDO'
           ELSE 'CONTRATO' END classe,
      count(distinct s.mid)::int enviados,
      count(distinct ev.mid) filter (where ev.event='email:opened')::int opens,
      count(distinct ev.mid) filter (where ev.event='email:clicked')::int clicks
    FROM sent s LEFT JOIN ev ON ev.mid = s.mid
    GROUP BY 1 ORDER BY 2 DESC`);
  console.table(r);
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });

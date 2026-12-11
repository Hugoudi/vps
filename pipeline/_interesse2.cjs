require('dotenv').config({ path: '.env.vercel-prod' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  // classifica pelo assunto: empenho / ata / contrato / multi-doc
  const r = await p.$queryRawUnsafe(`
    WITH sent AS (
      SELECT data->>'messageId' mid, data->>'email' email, data->>'subject' subj
      FROM "FunnelEvent" WHERE event='email:sent'
    ),
    ev AS (
      SELECT data->>'messageId' mid, event FROM "FunnelEvent"
      WHERE event IN ('email:opened','email:clicked')
        AND "createdAt" >= '2026-10-01'
        AND COALESCE(data->>'visitorKind','human')='human'
    )
    SELECT ev.event,
      CASE WHEN s.subj ILIKE '%empenho%' THEN 'EMPENHO'
           WHEN s.subj ILIKE '%ata de registro%' THEN 'ATA'
           WHEN s.subj ILIKE '%registros publicados%' THEN 'MULTI-DOC'
           WHEN s.subj ILIKE '%vence em%' THEN 'VENCENDO'
           ELSE 'CONTRATO' END classe,
      count(*)::int hits, count(distinct s.email)::int leads
    FROM ev JOIN sent s ON s.mid = ev.mid
    GROUP BY 1, 2 ORDER BY 1, 3 DESC`);
  console.log(JSON.stringify(r, null, 0));

  // quem clicou/veio pro convite — detalhe
  const leads = await p.$queryRawUnsafe(`
    SELECT distinct s.email, s.subj FROM "FunnelEvent" ev
    JOIN (SELECT data->>'messageId' mid, data->>'email' email, data->>'subject' subj
          FROM "FunnelEvent" WHERE event='email:sent') s ON s.mid = ev.data->>'messageId'
    WHERE ev.event='email:clicked' AND ev."createdAt">='2026-10-01'
      AND COALESCE(ev.data->>'visitorKind','human')='human'`);
  console.log('\ncliques humanos:', JSON.stringify(leads.map(l=>l.subj).slice(0,15), null, 0));
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });

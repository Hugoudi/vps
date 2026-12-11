require('dotenv').config({ path: '.env.vercel-prod' });
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const r = await p.$queryRawUnsafe(`
    WITH sent AS (
      SELECT data->>'messageId' mid, data->>'email' email, data->>'subject' subj
      FROM "FunnelEvent" WHERE event='email:sent'
    ),
    ev AS (
      SELECT COALESCE(data->>'messageId', data->>'email') mid,
             data->>'email' email2, event, "createdAt"
      FROM "FunnelEvent"
      WHERE event IN ('email:opened','email:clicked')
        AND "createdAt" >= '2026-10-01'
        AND COALESCE(data->>'visitorKind','human')='human'
    )
    SELECT ev.event, count(*)::int hits, count(distinct s.email)::int leads,
      coalesce(c."tipoContratoNome", c."pdfTipoDocumento", s.subj) tipo
    FROM ev JOIN sent s ON s.mid = ev.mid
    LEFT JOIN "PncpContratoCache" c ON lower(coalesce(c."emailFornecedor",c."pdfEmailExtraido")) = lower(s.email)
      AND c."emailProspeccaoEnviadoEm" is not null
    GROUP BY 1, tipo ORDER BY 1, 3 DESC`);
  console.log(JSON.stringify(r, null, 1));
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });

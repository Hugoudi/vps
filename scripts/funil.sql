-- Dashboard do funil de aquisição — últimos 30 dias
-- Uso: executar no Neon SQL Editor ou via psql
SELECT
  count(*) FILTER (WHERE event='landing:cnpj_submitted')  AS cnpj,
  count(*) FILTER (WHERE event='landing:lead_captured')   AS leads,
  count(*) FILTER (WHERE event='signup:start' AND source='landing_cnpj') AS signup_start,
  count(*) FILTER (WHERE event='signup:complete' AND data->>'cnpj' IS NOT NULL) AS signup_done,
  count(*) FILTER (WHERE event='checkout:started')        AS checkout,
  count(*) FILTER (WHERE event='checkout:completed')      AS pago
FROM "FunnelEvent" WHERE "createdAt" > now() - interval '30 days';

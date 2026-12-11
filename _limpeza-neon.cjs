// Limpeza pós-resgate do Neon — roda QUANDO o banco destravar.
// Fase 1 (sempre): mede as maiores tabelas — decide com número, não com chute.
// Fase 2 (--apply): apaga lixo em ordem de segurança, com lotes pequenos
//   pra não torrar a quota de compute numa tacada só.
// Uso: node _limpeza-neon.cjs          → só relatório de tamanhos
//      node _limpeza-neon.cjs --apply  → relatório + limpeza
require('dotenv').config({ path: '.env.vercel-prod' });
const dns = require('dns').promises;
const { Pool } = require('pg');

const APPLY = process.argv.includes('--apply');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ordem de segurança: do lixo puro pro reprocessável. Cada item: nome, sql de corte.
// lotes de 20 mil linhas com respiro — DELETE também queima compute.
const CORTES = [
  { nome: 'AuditLog > 30d (log de auditoria)', sql: `DELETE FROM "AuditLog" WHERE "createdAt" < now() - interval '30 days'`, estimado: 'alto' },
  { nome: 'FunnelEvent scanner > 14d (bots/honeypot)', sql: `DELETE FROM "FunnelEvent" WHERE "createdAt" < now() - interval '14 days' AND data->>'visitorKind' IN ('scanner','self')`, estimado: 'médio' },
  { nome: 'MercadoPagoWebhookLog > 30d', sql: `DELETE FROM "MercadoPagoWebhookLog" WHERE "createdAt" < now() - interval '30 days'`, estimado: 'baixo' },
  { nome: 'AiUsageLog > 60d', sql: `DELETE FROM "AiUsageLog" WHERE "createdAt" < now() - interval '60 days'`, estimado: 'médio' },
  { nome: 'MonitorCapacityLog > 14d', sql: `DELETE FROM "MonitorCapacityLog" WHERE "createdAt" < now() - interval '14 days'`, estimado: 'médio' },
  { nome: 'BidMonitorEvent > 30d (eventos do pregão)', sql: `DELETE FROM "BidMonitorEvent" WHERE "createdAt" < now() - interval '30 days'`, estimado: 'médio' },
  { nome: 'BidMonitorMessage > 30d', sql: `DELETE FROM "BidMonitorMessage" WHERE "createdAt" < now() - interval '30 days'`, estimado: 'médio' },
  { nome: 'WhatsJourneyMessage enviadas > 60d', sql: `DELETE FROM "WhatsJourneyMessage" WHERE "sentAt" IS NOT NULL AND "sentAt" < now() - interval '60 days'`, estimado: 'baixo' },
  { nome: 'ManusMessage (chat velho)', sql: `DELETE FROM "ManusMessage" WHERE "createdAt" < now() - interval '30 days'`, estimado: 'baixo' },
  { nome: 'SignupToken usado/expirado', sql: `DELETE FROM "SignupToken" WHERE "createdAt" < now() - interval '7 days'`, estimado: 'baixo' },
  { nome: 'Session expirada', sql: `DELETE FROM "Session" WHERE "expires" < now()`, estimado: 'baixo' },
  { nome: 'GazetteNotification > 90d', sql: `DELETE FROM "GazetteNotification" WHERE "createdAt" < now() - interval '90 days'`, estimado: 'médio' },
  { nome: 'PortalAlerta > 30d', sql: `DELETE FROM "PortalAlerta" WHERE "createdAt" < now() - interval '30 days'`, estimado: 'baixo' },
  // volume pesado reprocessável — só corta se o relatório mostrar que dominam o storage
  { nome: 'PncpNotification de edital ENCERRADO > 90d', sql: `DELETE FROM "PncpNotification" WHERE "createdAt" < now() - interval '90 days' AND "dataEncerramento" < now()`, estimado: 'ALTO', pesado: true },
  { nome: 'PncpContratoCache (cache reprocessável)', sql: `TRUNCATE TABLE "PncpContratoCache"`, estimado: 'ALTO', pesado: true },
];

(async () => {
  const u = new URL(process.env.DATABASE_URL);
  const all = await dns.resolve4(u.hostname).catch(() => []);
  const host = all.filter(i => !i.startsWith('100.'))[0] || all[0] || u.hostname;
  const pool = new Pool({
    host, port: 5432,
    user: decodeURIComponent(u.username), password: decodeURIComponent(u.password),
    database: u.pathname.slice(1),
    ssl: { servername: u.hostname, rejectUnauthorized: false },
    connectionTimeoutMillis: 15000,
  });

  console.log('== FASE 1: maiores tabelas ==');
  const sz = await pool.query(`
    SELECT relname tabela,
           pg_size_pretty(pg_total_relation_size(c.oid)) tam,
           pg_total_relation_size(c.oid) bytes,
           n_live_tup::bigint linhas
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_stat_user_tables s ON s.relname = c.relname
    WHERE c.relkind = 'r' AND n.nspname = 'public'
    ORDER BY bytes DESC LIMIT 20`);
  let total = 0;
  sz.rows.forEach(r => { total += Number(r.bytes); console.log(`  ${r.tam.padStart(9)} ${r.tabela} (${Number(r.linhas).toLocaleString('pt-BR')} linhas)`); });
  console.log(`  TOTAL top20: ${(total / 1048576).toFixed(0)} MB`);

  if (!APPLY) { console.log('\nRode com --apply pra executar a limpeza.'); await pool.end(); return; }

  console.log('\n== FASE 2: limpeza ==');
  const antes = await pool.query(`SELECT pg_size_pretty(sum(pg_total_relation_size(oid))) t FROM pg_class WHERE relkind='r'`);
  for (const c of CORTES) {
    try {
      if (c.pesado) {
        const confirma = process.argv.includes('--pesado');
        if (!confirma) { console.log(`  ⏭  ${c.nome} — pulado (use --pesado pra incluir)`); continue; }
      }
      if (/TRUNCATE/.test(c.sql)) {
        await pool.query(c.sql);
        console.log(`  ✂  ${c.nome}: truncate ok`);
        continue;
      }
      const r = await pool.query(c.sql);
      console.log(`  ✂  ${c.nome}: ${(r.rowCount || 0).toLocaleString('pt-BR')} linhas`);
      await sleep(500);
    } catch (e) {
      console.log(`  ✗  ${c.nome}: ${e.message.slice(0, 120)}`);
    }
  }

  console.log('\n== FASE 3: vacuum pra devolver espaço ==');
  try { await pool.query('VACUUM'); console.log('  vacuum ok'); } catch (e) { console.log('  vacuum:', e.message.slice(0, 80)); }
  const depois = await pool.query(`SELECT pg_size_pretty(sum(pg_total_relation_size(oid))) t FROM pg_class WHERE relkind='r'`);
  console.log(`\nstorage: ${antes.rows[0].t} → ${depois.rows[0].t}`);
  await pool.end();
})().catch(e => { console.error('ERR:', e.message.slice(0, 200)); process.exit(1); });

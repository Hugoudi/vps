const { Client } = require('pg');

async function main() {
  const client = new Client({
    host: 'localhost',
    port: 5432,
    database: 'controle',
    user: 'admin',
    password: '!Hugoudi2026#'
  });

  try {
    await client.connect();
    
    // Lista tabelas
    const tables = await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE '%contrato%'");
    console.log('Tabelas com contrato:');
    tables.rows.forEach(r => console.log('  -', r.tablename));

    // Verifica se PncpContratoCache existe
    const res = await client.query("SELECT to_regclass('public.PncpContratoCache') as exists");
    console.log('\nPncpContratoCache existe?', res.rows[0].exists ? 'SIM' : 'NÃO');

    // Tenta contar com nome exato
    try {
      const count = await client.query('SELECT COUNT(*) as total FROM "PncpContratoCache"');
      console.log('Total em PncpContratoCache:', count.rows[0].total);
      
      const email = await client.query('SELECT COUNT(*) as total FROM "PncpContratoCache" WHERE "emailFornecedor" IS NOT NULL');
      console.log('Com email:', email.rows[0].total);
      
      const percent = Math.round((email.rows[0].total / count.rows[0].total) * 1000) / 10;
      console.log('Percentual:', percent + '%');
    } catch(e) {
      console.log('Erro ao contar:', e.message);
    }

  } catch (e) {
    console.error('Erro:', e.message);
  } finally {
    await client.end();
  }
}

main();

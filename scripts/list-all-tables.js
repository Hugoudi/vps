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
    
    const tables = await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
    console.log('TODAS AS TABELAS NO BANCO:');
    tables.rows.forEach(r => console.log('  -', r.tablename));

  } catch (e) {
    console.error('Erro:', e.message);
  } finally {
    await client.end();
  }
}

main();

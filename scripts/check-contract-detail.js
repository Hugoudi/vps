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
    
    // Verifica estrutura da tabela PncpContractDetail
    const cols = await client.query(`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_name = 'PncpContractDetail'
      ORDER BY ordinal_position
    `);
    console.log('Colunas em PncpContractDetail:');
    cols.rows.forEach(r => console.log('  -', r.column_name, '(' + r.data_type + ')'));

    // Conta registros
    const count = await client.query('SELECT COUNT(*) as total FROM "PncpContractDetail"');
    console.log('\nTotal registros:', count.rows[0].total);

    // Verifica se tem valor
    const valor = await client.query('SELECT COUNT(*) as total FROM "PncpContractDetail" WHERE valor IS NOT NULL');
    console.log('Com valor:', valor.rows[0].total);

    // Amostra
    const sample = await client.query('SELECT objeto, valor, uf, cnpjOrgao, nomeOrgao FROM "PncpContractDetail" LIMIT 3');
    console.log('\nAmostra:');
    sample.rows.forEach(r => console.log(' ', r));

  } catch (e) {
    console.error('Erro:', e.message);
  } finally {
    await client.end();
  }
}

main();

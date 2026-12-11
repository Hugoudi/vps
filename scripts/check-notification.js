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
    
    const count = await client.query('SELECT COUNT(*) as total FROM "PncpNotification"');
    console.log('Total PncpNotification:', count.rows[0].total);

    const comValor = await client.query('SELECT COUNT(*) as total FROM "PncpNotification" WHERE "valorEstimado" IS NOT NULL');
    console.log('Com valorEstimado:', comValor.rows[0].total);

    const semValor = await client.query('SELECT COUNT(*) as total FROM "PncpNotification" WHERE "valorEstimado" IS NULL');
    console.log('Sem valorEstimado:', semValor.rows[0].total);

    const percent = count.rows[0].total > 0 
      ? Math.round((comValor.rows[0].total / count.rows[0].total) * 1000) / 10 
      : 0;
    console.log('Percentual com valor:', percent + '%');

    // Por UF
    const uf = await client.query(`
      SELECT uf, COUNT(*) as total 
      FROM "PncpNotification" 
      WHERE "valorEstimado" IS NOT NULL 
      GROUP BY uf 
      ORDER BY total DESC 
      LIMIT 10
    `);
    console.log('\nTop 10 UFs (com valor):');
    uf.rows.forEach(r => console.log('  ', r.uf || 'XX', ':', r.total));

    // Data range
    const dates = await client.query(`
      SELECT 
        MAX("dataPublicacao") as recente,
        MIN("dataPublicacao") as antiga
      FROM "PncpNotification"
    `);
    console.log('\nData mais recente:', dates.rows[0].recente);
    console.log('Data mais antiga:', dates.rows[0].antiga);

  } catch (e) {
    console.error('Erro:', e.message);
  } finally {
    await client.end();
  }
}

main();

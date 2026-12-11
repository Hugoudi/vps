const { Client } = require('pg')
require('dotenv').config({ path: '.env.local' })

const DB = process.env.DATABASE_URL
if (!DB) { console.error('DATABASE_URL not found in .env.local'); process.exit(1) }

const client = new Client({ connectionString: DB })

client.connect().then(async () => {
  // Preview
  const r1 = await client.query(`SELECT COUNT(*) FROM "PncpNotification" WHERE keyword = '' OR keyword IS NULL`)
  console.log('Notificacoes com keyword vazia a deletar:', r1.rows[0].count)

  const r2 = await client.query(`SELECT COUNT(*) FROM "PncpNotification" WHERE keyword != '' AND keyword IS NOT NULL`)
  console.log('Notificacoes com keyword preenchida (serão mantidas):', r2.rows[0].count)

  // Executa o delete
  const r3 = await client.query(`DELETE FROM "PncpNotification" WHERE keyword = '' OR keyword IS NULL`)
  console.log('Deletadas:', r3.rowCount, 'notificacoes')

  // Confirma
  const r4 = await client.query(`SELECT COUNT(*) FROM "PncpNotification"`)
  console.log('Restante no banco:', r4.rows[0].count)

  await client.end()
}).catch(e => { console.error('ERRO:', e.message); process.exit(1) })

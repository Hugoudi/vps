const { Client } = require('pg')
const DB = 'postgresql://neondb_owner:npg_qGmEHL9NCu1D@ep-noisy-hat-am9lf1pp-pooler.c-5.us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require'
const client = new Client({ connectionString: DB })

client.connect().then(async () => {
  const r1 = await client.query('SELECT COUNT(*) FROM "PncpNotification"')
  console.log('Total PncpNotification:', r1.rows[0].count)

  const r2 = await client.query('SELECT COUNT(*) FROM "PncpKeyword" WHERE "isActive" = true')
  console.log('Keywords ativas:', r2.rows[0].count)

  const r3 = await client.query('SELECT keyword, "organizationId" FROM "PncpKeyword" WHERE "isActive" = true LIMIT 10')
  for (const k of r3.rows) console.log('  keyword:', k.keyword, '| org:', k.organizationId)

  const r4 = await client.query('SELECT objeto, keyword, "createdAt", "organizationId" FROM "PncpNotification" ORDER BY "createdAt" DESC LIMIT 5')
  console.log('\nUltimas notificacoes:')
  for (const n of r4.rows) {
    console.log(' -', n.keyword, '|', (n.objeto||'').substring(0,60), '| data:', n.createdAt?.toISOString?.()?.substring(0,10), '| org:', n.organizationId)
  }

  // Distribuicao por prazo
  const r5 = await client.query(`
    SELECT
      COUNT(*) as total,
      COUNT(CASE WHEN "dataEncerramentoProposta" > NOW() THEN 1 END) as futuras,
      COUNT(CASE WHEN "dataEncerramentoProposta" <= NOW() THEN 1 END) as passadas,
      COUNT(CASE WHEN "dataEncerramentoProposta" IS NULL THEN 1 END) as sem_prazo
    FROM "PncpNotification"
    WHERE "organizationId" = 'cmnpfac240000l4043a7i8zld'
  `)
  console.log('\nDistribuicao por prazo:', r5.rows[0])

  // Keyword vazias
  const r6 = await client.query(`SELECT COUNT(*) FROM "PncpNotification" WHERE keyword = '' OR keyword IS NULL`)
  console.log('Notificacoes com keyword vazia:', r6.rows[0].count)

  await client.end()
}).catch(e => console.error('ERRO:', e.message))



require("dotenv").config({ path: require("path").join(__dirname, "..", ".env.local") });
const { Client } = require("pg");

(async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  console.log("=== Usuário alvo: isSuperAdmin? ===");
  const u = await client.query(
    `SELECT id, email, role, "isSuperAdmin", "isActive", "organizationId" FROM "User" WHERE email ILIKE '%america@microtech.com.br%'`
  );
  for (const r of u.rows) console.log(JSON.stringify(r));

  console.log("\n=== Todos os superadmins do sistema ===");
  const sa = await client.query(
    `SELECT id, email, role, "isSuperAdmin", "organizationId" FROM "User" WHERE "isSuperAdmin" = true`
  );
  console.log("count:", sa.rowCount);
  for (const r of sa.rows) console.log(JSON.stringify(r));

  console.log("\n=== Sessions ativas do usuário alvo ===");
  const s = await client.query(
    `SELECT id, token, "createdAt", "expiresAt" FROM "Session" WHERE "userId" = $1 ORDER BY "createdAt" DESC LIMIT 10`,
    [u.rows[0]?.id]
  );
  console.log("count:", s.rowCount);
  for (const r of s.rows) console.log(JSON.stringify(r));

  console.log("\n=== trial-expire: invalida cache? ===");
  // Apenas confirma que trial-expire NÃO chama invalidateSessionCache

  await client.end();
})().catch((e) => { console.error(e); process.exit(1); });

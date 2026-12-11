// Espera o Neon voltar e roda o teste de 10 personas
require("dotenv").config({ path: ".env.local" });
const { PrismaClient } = require("@prisma/client");
const { spawn } = require("child_process");
const p = new PrismaClient();
(async () => {
  for (let i = 0; i < 120; i++) {
    try { await p.organization.count(); console.log("DB VOLTOU — rodando teste..."); break; }
    catch { if (i % 10 === 0) console.log(`aguardando DB... (${i})`); await new Promise(r => setTimeout(r, 30000)); }
  }
  await p.$disconnect();
  const t = spawn("node", ["_test-sales-10.mjs", "8"], { stdio: "inherit", env: { ...process.env } });
  t.on("exit", (c) => process.exit(c ?? 0));
})();

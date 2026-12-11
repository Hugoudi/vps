const { execSync } = require("child_process");

function run(cmd, { capture = false, fatal = true } = {}) {
  console.log(`> ${cmd}`);
  try {
    return execSync(cmd, { stdio: capture ? "pipe" : "inherit", cwd: process.cwd() });
  } catch (e) {
    console.error(`> ERRO em: ${cmd}`);
    const err = e;
    if (err.stdout) console.error(String(err.stdout));
    if (err.stderr) console.error(String(err.stderr));
    console.error(err.message || String(err));
    if (fatal) process.exit(1);
    return null;
  }
}

// Sempre regenera o Prisma Client (só precisa do schema, não do banco)
// Limpa cache antigo primeiro para garantir que mudanças de schema sejam aplicadas
run("node -e \"const fs=require('fs');fs.rmSync('node_modules/.prisma/client',{recursive:true,force:true})\"", { fatal: false });
run("npx prisma generate");

if (process.env.DATABASE_URL) {
  // Aplica migrations pendentes no deploy. Se falhar (timeout, lock, etc),
  // continua o build — as migrations podem ser aplicadas manualmente depois.
  run("npx prisma migrate deploy", { fatal: false });
} else {
  console.log("> DATABASE_URL não disponível, pulando migrate deploy");
}

run("npx next build", { capture: true });

// Runs the actual app against a disposable local database. Never loads provider credentials.
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const dotenv = require("dotenv");
const env = { ...process.env };
for (const file of [".env", ".env.local", ".env.development", ".env.development.local"]) {
  if (fs.existsSync(file)) {
    for (const key of Object.keys(dotenv.parse(fs.readFileSync(file)))) env[key] = "";
  }
}
for (const key of Object.keys(env)) {
  if (/RESEND|BREVO|UPSTASH|TURNSTILE|MP_|MERCADO|OPENAI|TELEGRAM|WHATSAPP|VERCEL|PRISMA_TRANSPORT/.test(key)) env[key] = "";
}
Object.assign(env, {
  DATABASE_URL: "postgresql://postgres@127.0.0.1:55439/postgres",
  DIRECT_URL: "postgresql://postgres@127.0.0.1:55439/postgres",
  NEXT_PUBLIC_APP_URL: "http://localhost:3107",
  APP_URL: "http://localhost:3107",
  CRON_SECRET: "local-e2e-cron",
  MP_ACCESS_TOKEN: "TEST-local-fixture",
  NEXT_PUBLIC_MP_PUBLIC_KEY: "TEST-local-fixture",
  RESEND_API_KEY: "re_local_fixture",
  NODE_OPTIONS: `--require="${path.resolve("e2e/funnel-services.cjs").replace(/\\/g, "/")}"`,
});
const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "-p", "3107"], { env, stdio: "inherit" });
child.on("exit", code => process.exit(code ?? 1));

const fs = require("fs");
const path = require("path");

function loadEnv(envPath = ".env") {
  const abs = path.resolve(process.cwd(), envPath);
  if (!fs.existsSync(abs)) return;
  const lines = fs.readFileSync(abs, "utf8").split(/\r?\n/);
  for (const line of lines) {
    if (!line || line.trim().startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

function fmtNow() {
  return new Date().toISOString();
}

async function runScan(baseUrl, cronSecret) {
  const res = await fetch(`${baseUrl}/api/cron/portais-scan`, {
    method: "POST",
    headers: { Authorization: `Bearer ${cronSecret}` },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`HTTP ${res.status}: ${body.slice(0, 300)}`);
  }

  return res.json();
}

async function main() {
  loadEnv();

  const baseUrl = process.env.APP_BASE_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const cronSecret = process.env.CRON_SECRET;
  const intervalMinutes = Number(process.env.PORTAIS_SCAN_INTERVAL_MINUTES || "30");

  if (!cronSecret) {
    console.error("[portais-scan-loop] CRON_SECRET não encontrado no ambiente/.env");
    process.exit(1);
  }
  if (!Number.isFinite(intervalMinutes) || intervalMinutes <= 0) {
    console.error("[portais-scan-loop] PORTAIS_SCAN_INTERVAL_MINUTES inválido");
    process.exit(1);
  }

  const intervalMs = Math.floor(intervalMinutes * 60_000);

  console.log(`[portais-scan-loop] iniciado em ${fmtNow()}`);
  console.log(`[portais-scan-loop] baseUrl=${baseUrl}`);
  console.log(`[portais-scan-loop] intervalo=${intervalMinutes} min`);

  const tick = async () => {
    const started = Date.now();
    try {
      const data = await runScan(baseUrl, cronSecret);
      const stats = data?.stats || {};
      console.log(
        `[portais-scan-loop] ${fmtNow()} ok portais=${stats.portais ?? 0} orgs=${stats.orgs ?? 0} licitacoes=${stats.licitacoes ?? 0} inserted=${stats.inserted ?? 0} errors=${(stats.errors || []).length}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[portais-scan-loop] ${fmtNow()} erro: ${msg}`);
    } finally {
      const elapsed = Date.now() - started;
      console.log(`[portais-scan-loop] duração=${elapsed}ms`);
    }
  };

  await tick();
  const timer = setInterval(tick, intervalMs);

  const shutdown = () => {
    clearInterval(timer);
    console.log(`[portais-scan-loop] finalizado em ${fmtNow()}`);
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  const msg = err instanceof Error ? err.stack || err.message : String(err);
  console.error(`[portais-scan-loop] fatal: ${msg}`);
  process.exit(1);
});

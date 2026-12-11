const fs = require("fs");
const path = require("path");
const { PrismaClient } = require("@prisma/client");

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

async function safeJson(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, status: res.status, json: await res.json() };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function logResult(name, ok, details) {
  const status = ok ? "OK" : "FAIL";
  console.log(`[${status}] ${name}${details ? ` - ${details}` : ""}`);
}

async function main() {
  loadEnv();
  const checks = [];

  const requiredEnv = [
    "DATABASE_URL",
    "CRON_SECRET",
    "SCRAPER_WORKER_URL",
    "SCRAPER_WORKER_SECRET",
    "NEXT_PUBLIC_APP_URL",
  ];

  for (const key of requiredEnv) {
    const value = process.env[key];
    const ok = Boolean(value && value.trim());
    checks.push({ name: `ENV ${key}`, ok, details: ok ? "presente" : "ausente" });
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const workerUrl = process.env.SCRAPER_WORKER_URL || "http://localhost:4000";

  const appHealth = await safeJson(`${appUrl}/api/health`);
  checks.push({
    name: "App health",
    ok: appHealth.ok,
    details: appHealth.ok ? "respondeu" : appHealth.error || `status=${appHealth.status}`,
  });

  const workerHealth = await safeJson(`${workerUrl}/health`);
  checks.push({
    name: "Worker health",
    ok: workerHealth.ok,
    details: workerHealth.ok ? "respondeu" : workerHealth.error || `status=${workerHealth.status}`,
  });

  const prisma = new PrismaClient();
  try {
    const [activePortais, activeKeywords, recentScans] = await Promise.all([
      prisma.portalScraperConfig.count({ where: { isActive: true } }),
      prisma.pncpKeyword.count({ where: { isActive: true } }),
      prisma.portalScraperConfig.count({
        where: {
          isActive: true,
          lastScrapedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        },
      }),
    ]);

    checks.push({
      name: "Portais ativos",
      ok: activePortais > 0,
      details: `ativos=${activePortais}`,
    });
    checks.push({
      name: "Keywords ativas",
      ok: activeKeywords > 0,
      details: `ativas=${activeKeywords}`,
    });
    checks.push({
      name: "Scans em 24h",
      ok: recentScans > 0,
      details: `com_sucesso_24h=${recentScans}`,
    });
  } finally {
    await prisma.$disconnect();
  }

  for (const c of checks) {
    logResult(c.name, c.ok, c.details);
  }

  const failed = checks.filter((c) => !c.ok);
  const summary = {
    total: checks.length,
    ok: checks.length - failed.length,
    failed: failed.length,
    timestamp: new Date().toISOString(),
  };

  const outDir = path.resolve(process.cwd(), "reports", "go-live");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `readiness-${new Date().toISOString().slice(0, 10)}.json`);
  fs.writeFileSync(outPath, JSON.stringify({ summary, checks }, null, 2), "utf8");
  console.log(`\nRelatório salvo em: ${outPath}`);

  if (failed.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack || err.message : String(err));
  process.exit(1);
});

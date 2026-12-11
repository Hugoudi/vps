const fs = require("fs");
const path = require("path");
const { PrismaClient } = require("@prisma/client");

function loadEnv(envPath = ".env") {
  const abs = path.resolve(process.cwd(), envPath);
  if (!fs.existsSync(abs)) return;
  for (const line of fs.readFileSync(abs, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

async function sendWebhook(message) {
  const webhook = process.env.ALERT_WEBHOOK_URL;
  if (!webhook) return false;
  try {
    const res = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: message }),
      signal: AbortSignal.timeout(8_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  loadEnv();
  const prisma = new PrismaClient();

  const lookbackHours = Number(process.env.SLO_LOOKBACK_HOURS || "24");
  const minSuccessRate = Number(process.env.SLO_MIN_SUCCESS_RATE || "0.85");
  const since = new Date(Date.now() - lookbackHours * 60 * 60 * 1000);

  try {
    const rows = await prisma.portalScraperConfig.findMany({
      where: { isActive: true },
      select: { id: true, plataforma: true, nome: true, lastScrapedAt: true, lastError: true },
      orderBy: [{ plataforma: "asc" }, { nome: "asc" }],
    });

    const total = rows.length;
    const successful = rows.filter((r) => r.lastScrapedAt && r.lastScrapedAt >= since && !r.lastError).length;
    const withError = rows.filter((r) => Boolean(r.lastError)).length;
    const successRate = total > 0 ? successful / total : 0;

    const report = {
      timestamp: new Date().toISOString(),
      total,
      successful,
      withError,
      successRate,
      lookbackHours,
      minSuccessRate,
      ok: successRate >= minSuccessRate,
    };

    const outDir = path.resolve(process.cwd(), "reports", "slo");
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, `slo-${new Date().toISOString().slice(0, 10)}.json`),
      JSON.stringify(report, null, 2),
      "utf8"
    );

    console.log(JSON.stringify(report, null, 2));

    if (!report.ok) {
      const sent = await sendWebhook(
        `[SLO] Monitoramento degradado: successRate=${(successRate * 100).toFixed(1)}% (min ${(minSuccessRate * 100).toFixed(0)}%), total=${total}, erro=${withError}`
      );
      if (sent) console.log("Alerta enviado ao webhook.");
      process.exit(1);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack || err.message : String(err));
  process.exit(1);
});

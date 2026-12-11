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

function dayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

async function main() {
  loadEnv();
  const prisma = new PrismaClient();
  const now = new Date();
  const dayStart = new Date(now);
  dayStart.setUTCHours(0, 0, 0, 0);

  try {
    const portais = await prisma.portalScraperConfig.findMany({
      select: {
        id: true,
        plataforma: true,
        nome: true,
        isActive: true,
        lastScrapedAt: true,
        lastError: true,
        _count: { select: { alertas: true } },
      },
      orderBy: [{ plataforma: "asc" }, { nome: "asc" }],
    });

    const alerts24hByPortal = await prisma.portalAlerta.groupBy({
      by: ["portalId"],
      where: { createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      _count: { _all: true },
    });

    const alerts24hMap = Object.fromEntries(alerts24hByPortal.map((r) => [r.portalId, r._count._all]));

    const perPlatform = {};
    for (const p of portais) {
      const key = p.plataforma;
      if (!perPlatform[key]) {
        perPlatform[key] = {
          total: 0,
          ativos: 0,
          comErro: 0,
          alertas24h: 0,
          alertasTotal: 0,
        };
      }
      perPlatform[key].total += 1;
      if (p.isActive) perPlatform[key].ativos += 1;
      if (p.lastError) perPlatform[key].comErro += 1;
      perPlatform[key].alertas24h += alerts24hMap[p.id] || 0;
      perPlatform[key].alertasTotal += p._count.alertas;
    }

    const totals = {
      totalPortais: portais.length,
      ativos: portais.filter((p) => p.isActive).length,
      comErro: portais.filter((p) => Boolean(p.lastError)).length,
      alertas24h: Object.values(alerts24hMap).reduce((a, b) => a + b, 0),
      alertasTotal: portais.reduce((acc, p) => acc + p._count.alertas, 0),
      escaneadosHoje: portais.filter((p) => p.lastScrapedAt && p.lastScrapedAt >= dayStart).length,
    };

    const report = {
      generatedAt: now.toISOString(),
      day: dayKey(now),
      totals,
      perPlatform,
      portais,
    };

    const outDir = path.resolve(process.cwd(), "reports", "portais");
    fs.mkdirSync(outDir, { recursive: true });
    const outPath = path.join(outDir, `report-${dayKey(now)}.json`);
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2), "utf8");

    console.log(JSON.stringify({ ok: true, outPath, totals }, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  const msg = err instanceof Error ? err.stack || err.message : String(err);
  console.error(`[portais-report-daily] fatal: ${msg}`);
  process.exit(1);
});

/**
 * Lista os hostnames mais frequentes em PncpNotification.linkSistemaOrigem
 * e marca quais NÃO são reconhecidos pelo mapa de plataformas (lib/platforms).
 *
 * Uso: npx tsx scripts/check-portal-hosts.ts
 */
import { readFileSync } from "fs";
import { Client } from "pg";
import { getPortalInfo } from "../lib/platforms";

// Carrega .env.vercel-prod manualmente (dotenv não é dependência do projeto)
for (const line of readFileSync(".env.vercel-prod", "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

async function main() {
  const url = process.env.DATABASE_URL?.replace(/channel_binding=require&?/, "");
  if (!url) throw new Error("DATABASE_URL não encontrada");
  const db = new Client({ connectionString: url, connectionTimeoutMillis: 30000 });
  await db.connect();

  const { rows } = await db.query(`
    SELECT "linkSistemaOrigem", COUNT(*)::int AS total
    FROM "PncpNotification"
    WHERE "linkSistemaOrigem" IS NOT NULL AND "linkSistemaOrigem" <> ''
    GROUP BY 1 ORDER BY 2 DESC
  `);

  const hostCount = new Map<string, number>();
  for (const r of rows) {
    let host = "";
    try {
      host = new URL(r.linkSistemaOrigem).hostname.replace(/^www\./, "");
    } catch {
      host = String(r.linkSistemaOrigem).slice(0, 60);
    }
    hostCount.set(host, (hostCount.get(host) ?? 0) + r.total);
  }

  const sorted = [...hostCount.entries()].sort((a, b) => b[1] - a[1]);
  let matched = 0, unmatched = 0;
  console.log(`\nTotal de hostnames distintos: ${sorted.length}\n`);
  console.log("── SEM MATCH (ordenados por frequência) ──");
  for (const [host, count] of sorted) {
    const info = getPortalInfo(host);
    if (info) { matched += count; continue; }
    unmatched += count;
    console.log(`  ${String(count).padStart(5)}  ${host}`);
  }
  const total = matched + unmatched;
  console.log(`\nCobertura: ${matched}/${total} registros (${((matched / total) * 100).toFixed(1)}%)`);

  await db.end();
}

main().catch((e) => { console.error(e.message); process.exit(1); });

/**
 * scripts/gen-sql-update-ativos.cjs
 * 
 * 1. Busca todos os portais do banco (via DATABASE_URL)
 * 2. Testa cada URL via HTTP HEAD em paralelo
 * 3. Gera SQL com UPDATE setando isActive=true/false conforme resultado
 *
 * node scripts/gen-sql-update-ativos.cjs
 * ou com filtro:
 * node scripts/gen-sql-update-ativos.cjs --plataforma=BLL --uf=SP
 */

require("dotenv").config({ path: require("path").join(__dirname, "..", ".env.local") });
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const { Client } = require("pg");
const https = require("https");
const http  = require("http");
const fs    = require("fs");
const path  = require("path");

const args       = process.argv.slice(2);
const UF         = (args.find(a => a.startsWith("--uf=")) ?? "").split("=")[1]?.toUpperCase();
const PLAT       = (args.find(a => a.startsWith("--plataforma=")) ?? "").split("=")[1]?.toUpperCase();
const CONC       = parseInt((args.find(a => a.startsWith("--concorrencia=")) ?? "").split("=")[1] ?? "30");

const DB_URL = process.env.DATABASE_URL;
if (!DB_URL) { console.error("❌ DATABASE_URL não definida"); process.exit(1); }

// Portais agregadores — URL base sempre válida, não precisa testar por município
const AGREGADORES = new Set(["LICITANET", "BBMNET", "COMPRASNET", "LICITACOES_E", "PORTAL_COMPRAS", "TCE_SP", "TCE_MG", "TCE_BA", "TCE_GO"]);

function checkUrl(url, ms = 5000) {
  return new Promise(resolve => {
    const lib = url.startsWith("https") ? https : http;
    try {
      const req = lib.request(url, { method: "HEAD", timeout: ms,
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
      }, res => resolve(res.statusCode >= 200 && res.statusCode < 400));
      req.on("timeout", () => { req.destroy(); resolve(false); });
      req.on("error",   () => resolve(false));
      req.end();
    } catch { resolve(false); }
  });
}

async function lote(items, fn, concorrencia) {
  const results = [];
  for (let i = 0; i < items.length; i += concorrencia) {
    const batch = await Promise.all(items.slice(i, i + concorrencia).map(fn));
    results.push(...batch);
    process.stdout.write(`\r  ⏳ ${Math.min(i + concorrencia, items.length)}/${items.length}...`);
  }
  process.stdout.write("\n");
  return results;
}

async function main() {
  const db = new Client({ connectionString: DB_URL });
  await db.connect();

  let q = `SELECT id, plataforma, "baseUrl", "isActive" FROM "PortalScraperConfig" WHERE 1=1`;
  const p = [];
  if (UF)   { p.push(UF);   q += ` AND uf = $${p.length}`; }
  if (PLAT) { p.push(PLAT); q += ` AND plataforma = $${p.length}`; }
  q += ` ORDER BY plataforma, "baseUrl" LIMIT 50000`;

  const { rows } = await db.query(q, p);
  await db.end();

  console.log(`📋 ${rows.length} portais carregados${UF ? ` (${UF})` : ""}${PLAT ? ` (${PLAT})` : ""}`);
  console.log(`🌐 Testando URLs (${CONC} paralelo)...\n`);

  // Testa URLs únicas — agrega por baseUrl para não repetir
  const urlMap = new Map(); // baseUrl -> ok
  const urlsAgregadoras = new Set();

  // Agregadores: testa só 1 vez a URL base
  for (const r of rows) {
    if (AGREGADORES.has(r.plataforma)) urlsAgregadoras.add(r.baseUrl);
  }
  for (const url of urlsAgregadoras) {
    const ok = await checkUrl(url);
    urlMap.set(url, ok);
    console.log(`  ${ok ? "✅" : "❌"} ${url}`);
  }

  // Individuais: deduplica por baseUrl
  const individuais = rows.filter(r => !AGREGADORES.has(r.plataforma));
  const urlsUnicas  = [...new Set(individuais.map(r => r.baseUrl))];
  console.log(`\n  ${urlsUnicas.length} URLs únicas para testar...`);

  await lote(urlsUnicas, async (url) => {
    const ok = await checkUrl(url);
    urlMap.set(url, ok);
    return ok;
  }, CONC);

  // Separa IDs por resultado
  const ativar   = rows.filter(r =>  urlMap.get(r.baseUrl) === true  && !r.isActive).map(r => `'${r.id}'`);
  const desativar = rows.filter(r => urlMap.get(r.baseUrl) === false && r.isActive &&
    !AGREGADORES.has(r.plataforma)).map(r => `'${r.id}'`);

  const total    = rows.length;
  const confirmados = rows.filter(r => urlMap.get(r.baseUrl) === true).length;
  const invalidos   = rows.filter(r => urlMap.get(r.baseUrl) === false).length;

  console.log(`\n  ✅ Confirmados: ${confirmados} | ❌ Inválidos: ${invalidos}`);
  console.log(`  → Serão ativados:   ${ativar.length}`);
  console.log(`  → Serão desativados: ${desativar.length}`);

  // Gera SQL
  const lines = [];
  lines.push("-- ================================================================");
  lines.push("-- SQL gerado por gen-sql-update-ativos.cjs");
  lines.push(`-- Verificados: ${total} | Confirmados: ${confirmados} | Inválidos: ${invalidos}`);
  lines.push(`-- Gerado em: ${new Date().toISOString()}`);
  lines.push("-- ================================================================\n");

  if (ativar.length > 0) {
    lines.push(`-- Ativa ${ativar.length} portais com URL confirmada`);
    // Divide em lotes de 500 para não estourar o SQL
    for (let i = 0; i < ativar.length; i += 500) {
      const slice = ativar.slice(i, i + 500).join(", ");
      lines.push(`UPDATE "PortalScraperConfig" SET "isActive" = true, "updatedAt" = now()`);
      lines.push(`WHERE id IN (${slice});\n`);
    }
  }

  if (desativar.length > 0) {
    lines.push(`-- Desativa ${desativar.length} portais com URL inválida`);
    for (let i = 0; i < desativar.length; i += 500) {
      const slice = desativar.slice(i, i + 500).join(", ");
      lines.push(`UPDATE "PortalScraperConfig" SET "isActive" = false, "updatedAt" = now()`);
      lines.push(`WHERE id IN (${slice});\n`);
    }
  }

  lines.push("-- Resultado final");
  lines.push(`SELECT plataforma, COUNT(*) as total, COUNT(*) FILTER (WHERE "isActive") as ativos`);
  lines.push(`FROM "PortalScraperConfig" GROUP BY plataforma ORDER BY ativos DESC;`);

  const outPath = path.join(__dirname, "..", "prisma", "migrations",
    "20260506000000_add_portal_plataformas", "update_ativos.sql");
  fs.writeFileSync(outPath, lines.join("\n"), "utf8");

  const kb = (fs.statSync(outPath).size / 1024).toFixed(0);
  console.log(`\n✅ SQL gerado: ${outPath} (${kb} kB)`);
  console.log("   Cole no Neon SQL Editor para aplicar.");
}

main().catch(e => { console.error("❌", e.message); process.exit(1); });

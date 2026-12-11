/**
 * scripts/verify-portais.cjs
 *
 * Verifica quais portais cadastrados realmente existem (HTTP 200/301/302).
 * - Atualiza isActive = true nos confirmados
 * - Mantém isActive = false nos que não respondem
 * - Gera relatório final por plataforma
 *
 * Execute: node scripts/verify-portais.cjs
 * Opções:
 *   --plataforma=BLL        (filtra plataforma)
 *   --uf=SP                 (filtra estado)
 *   --concorrencia=20       (requisições paralelas, default 15)
 *   --dry-run               (não atualiza o banco, só reporta)
 *
 * Requer DATABASE_URL no ambiente ou .env na raiz.
 */

require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const { Client } = require("pg");
const https = require("https");
const http = require("http");

const args = process.argv.slice(2);
const DRY_RUN      = args.includes("--dry-run");
const UF_FILTER    = (args.find(a => a.startsWith("--uf=")) ?? "").split("=")[1]?.toUpperCase();
const PLAT_FILTER  = (args.find(a => a.startsWith("--plataforma=")) ?? "").split("=")[1]?.toUpperCase();
const CONCORRENCIA = parseInt((args.find(a => a.startsWith("--concorrencia=")) ?? "").split("=")[1] ?? "15");

const DB_URL = process.env.DATABASE_URL;
if (!DB_URL) {
  console.error("❌ DATABASE_URL não definida. Defina no .env ou passe como variável de ambiente.");
  process.exit(1);
}

// ─── Teste de URL ──────────────────────────────────────────────────────────────
function checkUrl(url, timeoutMs = 6000) {
  return new Promise(resolve => {
    const lib = url.startsWith("https") ? https : http;
    try {
      const req = lib.request(url, { method: "HEAD", timeout: timeoutMs,
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
      }, res => {
        const ok = res.statusCode >= 200 && res.statusCode < 400;
        resolve({ ok, status: res.statusCode });
      });
      req.on("timeout", () => { req.destroy(); resolve({ ok: false, status: 0 }); });
      req.on("error",   () => resolve({ ok: false, status: 0 }));
      req.end();
    } catch {
      resolve({ ok: false, status: 0 });
    }
  });
}

// ─── Processar em lotes paralelos ─────────────────────────────────────────────
async function processLote(items, fn, concorrencia) {
  const results = [];
  for (let i = 0; i < items.length; i += concorrencia) {
    const lote = items.slice(i, i + concorrencia);
    const res = await Promise.all(lote.map(fn));
    results.push(...res);
    process.stdout.write(`\r  ✓ ${Math.min(i + concorrencia, items.length)}/${items.length} verificados...`);
  }
  console.log();
  return results;
}

async function main() {
  console.log("🔍 Verificação de portais cadastrados");
  console.log(`   Modo: ${DRY_RUN ? "DRY RUN" : "PRODUÇÃO (atualiza banco)"}`);
  console.log(`   Concorrência: ${CONCORRENCIA} requisições paralelas`);
  if (UF_FILTER)   console.log(`   Filtro UF: ${UF_FILTER}`);
  if (PLAT_FILTER) console.log(`   Filtro Plataforma: ${PLAT_FILTER}`);
  console.log();

  const db = new Client({ connectionString: DB_URL });
  await db.connect();

  // ── Buscar portais a verificar ──────────────────────────────────────────────
  let query = `SELECT id, plataforma, nome, uf, "baseUrl", "isActive" FROM "PortalScraperConfig" WHERE 1=1`;
  const params = [];

  if (UF_FILTER)   { params.push(UF_FILTER);   query += ` AND uf = $${params.length}`; }
  if (PLAT_FILTER) { params.push(PLAT_FILTER);  query += ` AND plataforma = $${params.length}`; }

  // Prioriza os inativos (os ativos já foram verificados antes)
  query += ` ORDER BY "isActive" ASC, plataforma, nome LIMIT 10000`;

  const { rows: portais } = await db.query(query, params);
  console.log(`📋 ${portais.length} portais para verificar\n`);

  if (portais.length === 0) {
    console.log("Nenhum portal encontrado com os filtros informados.");
    await db.end();
    return;
  }

  // ── Verificar URLs em paralelo ──────────────────────────────────────────────
  const stats = { confirmados: 0, invalidos: 0, erros: 0 };
  const confirmados = [];
  const invalidos   = [];

  // Para Licitanet e BbmNet (agregadores) — a URL base é sempre a mesma e válida
  // Não precisamos testar cada município individualmente
  const AGREGADORES = new Set(["LICITANET", "BBMNET", "COMPRASNET", "LICITACOES_E", "PORTAL_COMPRAS"]);

  const portaisParaTestar  = portais.filter(p => !AGREGADORES.has(p.plataforma));
  const portaisAgregadores = portais.filter(p =>  AGREGADORES.has(p.plataforma));

  // Agregadores: verifica 1 URL por plataforma, marca todos como válidos
  const urlsAgregadoras = [...new Set(portaisAgregadores.map(p => p.baseUrl))];
  const resultAgregadores = {};
  for (const url of urlsAgregadoras) {
    const { ok } = await checkUrl(url);
    resultAgregadores[url] = ok;
    console.log(`  ${ok ? "✅" : "❌"} Agregador: ${url}`);
  }
  for (const p of portaisAgregadores) {
    const ok = resultAgregadores[p.baseUrl] ?? false;
    if (ok) confirmados.push(p.id);
    else invalidos.push(p.id);
  }

  // Portais individuais: testa cada URL
  if (portaisParaTestar.length > 0) {
    console.log(`\n🌐 Testando ${portaisParaTestar.length} URLs individuais (${CONCORRENCIA} em paralelo)...`);
    await processLote(portaisParaTestar, async (p) => {
      const { ok } = await checkUrl(p.baseUrl);
      if (ok) { confirmados.push(p.id); stats.confirmados++; }
      else    { invalidos.push(p.id);   stats.invalidos++;   }
      return { ...p, ok };
    }, CONCORRENCIA);
  }

  // ── Atualizar banco ─────────────────────────────────────────────────────────
  if (!DRY_RUN) {
    if (confirmados.length > 0) {
      await db.query(
        `UPDATE "PortalScraperConfig" SET "isActive" = true, "updatedAt" = now() WHERE id = ANY($1::uuid[])`,
        [confirmados]
      );
    }
    if (invalidos.length > 0) {
      await db.query(
        `UPDATE "PortalScraperConfig" SET "isActive" = false, "updatedAt" = now() WHERE id = ANY($1::uuid[])`,
        [invalidos]
      );
    }
  }

  // ── Relatório final ─────────────────────────────────────────────────────────
  const { rows: resumo } = await db.query(`
    SELECT plataforma,
           COUNT(*) as total,
           COUNT(*) FILTER (WHERE "isActive") as ativos,
           COUNT(*) FILTER (WHERE NOT "isActive") as inativos
    FROM "PortalScraperConfig"
    GROUP BY plataforma
    ORDER BY ativos DESC, total DESC
  `);

  console.log("\n" + "═".repeat(65));
  console.log("📊 RELATÓRIO FINAL DO BANCO");
  console.log("═".repeat(65));
  console.log(`  ${"Plataforma".padEnd(20)} ${"Total".padStart(7)} ${"Ativos".padStart(8)} ${"Inativos".padStart(9)}`);
  console.log("─".repeat(65));
  let totalGeral = 0, totalAtivos = 0;
  for (const r of resumo) {
    console.log(`  ${r.plataforma.padEnd(20)} ${String(r.total).padStart(7)} ${String(r.ativos).padStart(8)} ${String(r.inativos).padStart(9)}`);
    totalGeral  += parseInt(r.total);
    totalAtivos += parseInt(r.ativos);
  }
  console.log("─".repeat(65));
  console.log(`  ${"TOTAL".padEnd(20)} ${String(totalGeral).padStart(7)} ${String(totalAtivos).padStart(8)}`);
  console.log("═".repeat(65));
  console.log(`\n  Verificados nesta execução: ${portais.length}`);
  console.log(`  Confirmados (URL OK):        ${confirmados.length}`);
  console.log(`  Inválidos (URL falhou):      ${invalidos.length}`);
  if (DRY_RUN) console.log("\n  ⚠ DRY RUN — banco não foi alterado");
  else         console.log("\n  ✅ Banco atualizado");

  await db.end();
}

main().catch(e => { console.error("❌ Erro:", e.message); process.exit(1); });

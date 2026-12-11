/**
 * scripts/probe-bll-betha.cjs
 * Extrai endpoints reais usados pelo BLL e Betha via análise dos JS bundles
 */
const https = require("https");
const http  = require("http");

function get(url, extraHeaders = {}) {
  return new Promise(resolve => {
    const lib = url.startsWith("https") ? https : http;
    const req = lib.get(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36",
        Accept: "text/html,application/json,*/*",
        "Accept-Language": "pt-BR,pt;q=0.9",
        ...extraHeaders,
      },
      timeout: 10000,
    }, res => {
      const chunks = [];
      res.on("data", d => chunks.push(d));
      res.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        resolve({ status: res.statusCode, body, ct: res.headers["content-type"] ?? "", loc: res.headers.location ?? "" });
      });
    });
    req.on("timeout", () => { req.destroy(); resolve({ status: 0, body: "TIMEOUT", ct: "", loc: "" }); });
    req.on("error", e => resolve({ status: 0, body: e.code ?? e.message, ct: "", loc: "" }));
  });
}

// Extrai URLs de scripts da HTML
function extractScripts(html, base) {
  const matches = [...html.matchAll(/src=["']([^"']+\.js[^"']*)/gi)];
  return matches.map(m => {
    const src = m[1];
    if (src.startsWith("http")) return src;
    if (src.startsWith("/")) return new URL(src, base).href;
    return new URL(src, base).href;
  });
}

// Procura padrões de chamada API no JS
function findApiPatterns(js) {
  const patterns = [];
  // fetch('/...'), $.ajax({url: '/...'})
  const fetchMatches = [...js.matchAll(/fetch\(['"`](\/[^'"`]+)/gi)];
  const ajaxMatches  = [...js.matchAll(/url\s*:\s*['"`](\/[^'"`]+)/gi)];
  const xhrMatches   = [...js.matchAll(/\.open\(['"]\w+['"],\s*['"`](\/[^'"`]+)/gi)];
  const apiMatches   = [...js.matchAll(/['"`](\/[a-z][^'"`]*(?:api|licitac|process|compra|search)[^'"`]*)/gi)];
  for (const m of [...fetchMatches, ...ajaxMatches, ...xhrMatches, ...apiMatches]) {
    const url = m[1];
    if (!patterns.includes(url)) patterns.push(url);
  }
  return patterns;
}

async function probeBLL() {
  console.log("\n========== BLL COMPRAS ==========");
  const base = "https://bllcompras.com";
  const r = await get(`${base}/Process/ProcessSearchPublic?param1=0`);
  console.log("Página principal:", r.status);

  // Extrai scripts
  const scripts = extractScripts(r.body, base);
  console.log("Scripts encontrados:", scripts.length);

  // Busca padrões API diretamente no HTML
  const htmlPatterns = findApiPatterns(r.body);
  if (htmlPatterns.length) {
    console.log("\nPadrões API no HTML:");
    htmlPatterns.slice(0, 20).forEach(p => console.log(" ", p));
  }

  // Analisa até 3 scripts
  for (const src of scripts.slice(0, 5)) {
    const rs = await get(src);
    if (rs.status !== 200) continue;
    const patterns = findApiPatterns(rs.body);
    if (patterns.length) {
      console.log(`\nPadrões em ${src.replace(base, "").slice(0, 80)}:`);
      patterns.slice(0, 15).forEach(p => console.log(" ", p));
    }
  }

  // Testa endpoints candidatos conhecidos
  const candidates = [
    "/Process/GetProcessSearchPublic",
    "/Process/SearchPublic",
    "/api/Process/Search",
    "/api/processo/publico",
    "/Processo/ListaPublica",
    "/Home/GetLicitacoesPublicas",
    "/api/licitacoes",
    "/DirectBuy/GetDirectBuySearchPublic",
  ];
  console.log("\nTestando endpoints candidatos:");
  for (const path of candidates) {
    const rc = await get(`${base}${path}?descricao=computador&pagina=1`, { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" });
    const icon = rc.status === 200 ? "✅" : rc.status === 0 ? "⛔" : "❌";
    const isJson = rc.ct.includes("json") || rc.body.trim().startsWith("{") || rc.body.trim().startsWith("[");
    console.log(`${icon} ${rc.status} ${path}${isJson ? " → JSON!" : ""}`);
    if (isJson && rc.status === 200) console.log("   BODY:", rc.body.slice(0, 200).replace(/\s+/g, " "));
  }
}

async function probeBetha() {
  console.log("\n========== BETHA TRANSPARÊNCIA ==========");
  const base = "https://transparencia.betha.cloud";
  const r = await get(base);
  console.log("Portal principal:", r.status);

  // Extrai scripts do SPA
  const scripts = extractScripts(r.body, base);
  console.log("Scripts encontrados:", scripts.length);
  scripts.slice(0, 5).forEach(s => console.log(" ", s.replace(base, "").slice(0, 80)));

  // Analisa o runtime/main do Angular
  for (const src of scripts.slice(0, 8)) {
    const rs = await get(src);
    if (rs.status !== 200 || rs.body.length < 100) continue;
    const patterns = findApiPatterns(rs.body);
    if (patterns.length) {
      console.log(`\nPadrões em ${src.replace(base, "").slice(0, 80)}:`);
      patterns.slice(0, 20).forEach(p => console.log(" ", p));
    }
  }

  // Testa endpoints candidatos Betha e-gov
  const candidates = [
    "https://e-gov.betha.com.br/transparencia/api/licitacoes?pagina=1&tamanhoPagina=5",
    "https://e-gov.betha.com.br/transparencia/01037-172/licitacoes-e-contratos/licitacoes?pagina=1",
    "https://e-gov.betha.com.br/transparencia/01037-172/licitacoes?pagina=1",
    "https://e-gov.betha.com.br/transparencia/01037-172/api/licitacoes-e-contratos?pagina=1",
    "https://e-gov.betha.com.br/transparencia/01037-172/compras/licitacoes?pagina=1",
  ];
  console.log("\nTestando endpoints candidatos Betha:");
  for (const url of candidates) {
    const rc = await get(url, { Accept: "application/json" });
    const icon = rc.status === 200 ? "✅" : rc.status === 0 ? "⛔" : "❌";
    const isJson = rc.ct.includes("json") || rc.body.trim().startsWith("{") || rc.body.trim().startsWith("[");
    console.log(`${icon} ${rc.status} ${url.replace("https://e-gov.betha.com.br", "").slice(0, 80)}${isJson ? " → JSON!" : ""}`);
    if (isJson && rc.status === 200) console.log("   BODY:", rc.body.slice(0, 200).replace(/\s+/g, " "));
  }
}

(async () => {
  await probeBLL();
  await probeBetha();
  console.log("\n=== FIM ===");
})().catch(console.error);

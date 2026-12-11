/**
 * Testa a página pública Betha e-gov para municípios conhecidos
 * e verifica se os dados são renderizados server-side no HTML.
 */
const https = require("https");
const http  = require("http");

function get(url) {
  return new Promise(resolve => {
    const lib = url.startsWith("https") ? https : http;
    const req = lib.get(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124",
        Accept: "text/html",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
      timeout: 12000,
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

const municipios = [
  "saojosedoscampos",
  "barueri",
  "osasco",
  "guarulhos",
  "campinas",
  "sbc",  // São Bernardo do Campo
];

async function main() {
  // 1. Testa subdomínios municipais Betha e-gov (padrão antigo)
  console.log("=== BETHA E-GOV subdomínios ===");
  for (const mun of municipios) {
    const url = `https://${mun}.e-gov.betha.com.br/compras01-view/edital.faces`;
    const r = await get(url);
    const hasData = r.body.includes("edital") || r.body.includes("licitac") || r.body.includes("Pregão");
    const icon = r.status === 200 ? (hasData ? "✅" : "⚠️ ") : r.status === 0 ? "⛔" : "❌";
    console.log(`${icon} ${r.status} ${url.replace("https://","").slice(0,60)}${r.loc ? " → " + r.loc.slice(0,50) : ""}`);
    if (r.status === 200 && hasData) {
      // Conta linhas de dados
      const rows = [...r.body.matchAll(/<tr[^>]*>/gi)].length;
      console.log(`   ${rows} <tr> encontradas, body: ${r.body.length} bytes`);
      // Mostra trecho com dados
      const idx = r.body.toLowerCase().indexOf("pregão");
      if (idx >= 0) console.log("   Trecho:", r.body.slice(Math.max(0,idx-100), idx+300).replace(/\s+/g," ").slice(0,300));
    }
  }

  // 2. Testa o portal cloud Betha (nova versão)
  console.log("\n=== BETHA CLOUD (transparencia.betha.cloud) ===");
  const cloudUrls = [
    "https://transparencia.betha.cloud/#/compras",
    "https://transparencia.betha.cloud/compras/licitacoes",
    "https://transparencia.betha.cloud/",
  ];
  for (const url of cloudUrls) {
    const r = await get(url);
    console.log(`${r.status === 200 ? "✅" : "❌"} ${r.status} ${url}`);
    console.log(`   body: ${r.body.length} bytes, <tr>: ${[...r.body.matchAll(/<tr/gi)].length}`);
    if (r.body.length < 500) console.log("  BODY:", r.body.slice(0,300));
  }

  // 3. Testa API REST do Betha licitações cloud
  console.log("\n=== BETHA API CLOUD ===");
  const apiUrls = [
    "https://licitacoes.betha.cloud/api/licitacoes?pagina=1&tamanhoPagina=10",
    "https://compras.betha.cloud/api/licitacoes?pagina=1",
    "https://e-gov.betha.com.br/compras21-api/licitacoes?pagina=1",
    "https://licitacoes-api.betha.com.br/licitacoes?pagina=1",
    "https://e-gov.betha.com.br/compras01-api/licitacoes?page=1&size=10",
    "https://e-gov.betha.com.br/compras21-api/publico/licitacoes?pagina=1",
  ];
  for (const url of apiUrls) {
    const r = await get(url);
    const isJson = r.ct.includes("json") || r.body.trim().startsWith("{") || r.body.trim().startsWith("[");
    const icon = r.status === 200 ? (isJson ? "✅ JSON" : "⚠️ HTML") : r.status === 0 ? "⛔" : "❌";
    console.log(`${icon} ${r.status} ${url.replace("https://","").slice(0,70)}`);
    if (r.status === 200 && isJson) console.log("  >>>", r.body.slice(0,300));
  }
}

main().catch(console.error);

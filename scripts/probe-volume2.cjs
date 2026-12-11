const https = require("https");
const http  = require("http");

function get(url, h) {
  return new Promise(resolve => {
    const lib = url.startsWith("https") ? https : http;
    const req = lib.get(url, {
      headers: { "User-Agent": "Mozilla/5.0 Chrome/124", Accept: "text/html,application/json,*/*", "Accept-Language": "pt-BR", ...(h||{}) },
      timeout: 12000,
    }, res => {
      const c = []; res.on("data", d => c.push(d)); res.on("end", () => {
        const body = Buffer.concat(c).toString("utf8");
        resolve({ status: res.statusCode, body, ct: res.headers["content-type"]??"", loc: res.headers.location??"" });
      });
    });
    req.on("timeout", () => { req.destroy(); resolve({ status:0, body:"TIMEOUT", ct:"", loc:"" }); });
    req.on("error", e => resolve({ status:0, body:e.code, ct:"", loc:"" }));
  });
}

async function main() {
  // 1. PNCP — quantas licitações publicadas hoje?
  console.log("=== PNCP volume hoje ===");
  const pncp = await get("https://pncp.gov.br/api/pncp/v1/contratacoes/publicacao?dataInicial=2026-05-07&dataFinal=2026-05-07&pagina=1&tamanhoPagina=5");
  console.log("status:", pncp.status, "json:", pncp.ct);
  if (pncp.status === 200) {
    try { const d = JSON.parse(pncp.body); console.log("total:", d.totalRegistros ?? d.totalElements ?? d.total, "items:", (d.data||d.content||[]).length); } catch(e) { console.log("parse err:", e.message, pncp.body.slice(0,100)); }
  } else console.log(pncp.body.slice(0,200));

  // 2. PNCP endpoint correto (que usamos no lib/pncp.ts)
  console.log("\n=== PNCP endpoint alternativo ===");
  const pncp2 = await get("https://pncp.gov.br/api/pncp/v1/orgaos/contratacoes?pagina=1&tamanhoPagina=5&dataPublicacaoInicial=2026-05-07&dataPublicacaoFinal=2026-05-07");
  console.log("status:", pncp2.status);
  if (pncp2.status === 200) {
    try { const d = JSON.parse(pncp2.body); console.log("total:", d.totalRegistros ?? d.totalElements ?? d.total); } catch {}
  }

  // 3. Licitanet — analisa HTML
  console.log("\n=== LICITANET HTML ===");
  const ln = await get("https://www.licitanet.com.br/pesquisa-publica");
  console.log("status:", ln.status, "body:", ln.body.length, "bytes");
  const trCount = (ln.body.match(/<tr/gi)||[]).length;
  const licitCount = (ln.body.match(/licitac|pregão|concorrência|dispensa/gi)||[]).length;
  console.log("<tr>:", trCount, "licit refs:", licitCount);
  // Procura total na página
  const totalMatch = ln.body.match(/(\d[\d.,]+)\s*(?:licitaç|resultado|registro|processo)/i);
  if (totalMatch) console.log("total mencionado:", totalMatch[0]);
  // Inline scripts com dados
  const scripts = [...ln.body.matchAll(/<script[^>]*>([\s\S]{50,}?)<\/script>/gi)].map(m=>m[1]);
  console.log("inline scripts:", scripts.length);
  if (scripts.length) console.log("script[0]:", scripts[0].slice(0,300).replace(/\s+/g," "));

  // 4. Licitanet JSON endpoint candidatos
  console.log("\n=== LICITANET JSON endpoints ===");
  const lnUrls = [
    "https://www.licitanet.com.br/api/publicacoes?page=0&size=5",
    "https://www.licitanet.com.br/api/licitacoes?pagina=1&tamanhoPagina=5",
    "https://api.licitanet.com.br/licitacoes?pagina=1",
    "https://www.licitanet.com.br/pesquisa-publica/licitacoes?pagina=1",
    "https://backend.licitanet.com.br/api/licitacoes",
  ];
  for (const url of lnUrls) {
    const r = await get(url, { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" });
    const isJson = r.ct.includes("json") || r.body.trim().startsWith("{") || r.body.trim().startsWith("[");
    const icon = r.status === 200 ? (isJson ? "✅" : "⚠️") : r.status===0?"⛔":`❌`;
    console.log(`${icon} ${r.status} ${url.replace("https://","").slice(0,60)}`);
    if (r.status===200 && isJson) console.log("  >>>", r.body.slice(0,200));
  }

  // 5. BEC-SP (bolsaeletronica)
  console.log("\n=== BEC-SP (Bolsa Eletrônica SP) ===");
  const becUrls = [
    "https://www.bec.sp.gov.br/BEC_OC_UI/aspx/OC_ConsultaPublica.aspx",
    "https://www.bec.sp.gov.br/sigeo/search.do?method=searchOC&tipo=2",
    "https://e-negociospublicos.sp.gov.br/",
  ];
  for (const url of becUrls) {
    const r = await get(url);
    const icon = r.status===200?"✅":r.status===0?"⛔":`❌${r.status}`;
    const rows = (r.body.match(/<tr/gi)||[]).length;
    console.log(`${icon} ${url.replace("https://","").slice(0,60)} rows=${rows}${r.loc?" → "+r.loc.slice(0,50):""}`);
  }
}

main().catch(console.error);

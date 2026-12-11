const https = require("https");

function get(url, headers) {
  return new Promise(resolve => {
    const req = https.get(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124",
        Accept: "text/html",
        "Accept-Language": "pt-BR,pt;q=0.9",
        ...(headers || {}),
      },
      timeout: 12000,
    }, res => {
      const chunks = [];
      res.on("data", d => chunks.push(d));
      res.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        resolve({ status: res.statusCode, body, ct: res.headers["content-type"] ?? "" });
      });
    });
    req.on("timeout", () => { req.destroy(); resolve({ status: 0, body: "TIMEOUT", ct: "" }); });
    req.on("error", e => resolve({ status: 0, body: e.code, ct: "" }));
  });
}

async function main() {
  const r = await get("https://bllcompras.com/Process/ProcessSearchPublic?param1=0");
  console.log("STATUS:", r.status);
  console.log("BODY LEN:", r.body.length);

  // Conta ProcessView links (cada um = uma licitação)
  const processLinks = [...r.body.matchAll(/ProcessView\?param1=([^"'\s]+)/g)];
  console.log("ProcessView links encontrados:", processLinks.length);

  // Procura elementos com dados de licitação
  const tableRows = r.body.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) ?? [];
  console.log("Table rows:", tableRows.length);

  // Procura divs com classes de resultado
  const resultDivs = r.body.match(/class="[^"]*(?:result|item|licit|process|row)[^"]*"/gi) ?? [];
  console.log("Result divs/classes:", resultDivs.slice(0, 10));

  // Imprime trecho do body que contém ProcessView para ver estrutura
  const idx = r.body.indexOf("ProcessView");
  if (idx >= 0) {
    console.log("\nTrecho ao redor de ProcessView:");
    console.log(r.body.slice(Math.max(0, idx - 400), Math.min(r.body.length, idx + 400)).replace(/\s+/g, " "));
  } else {
    console.log("\nNenhum ProcessView no body — dados podem ser carregados via JS assíncrono");
    // Procura scripts que fazem fetch
    const fetchIdx = r.body.toLowerCase().indexOf("processsearch");
    if (fetchIdx >= 0) {
      console.log("ProcessSearch no script:", r.body.slice(Math.max(0, fetchIdx - 200), Math.min(r.body.length, fetchIdx + 400)).replace(/\s+/g, " "));
    }
    // Mostra inline scripts
    const inlineScripts = [...r.body.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/gi)]
      .map(m => m[1].trim())
      .filter(s => s.length > 50);
    console.log("Inline scripts:", inlineScripts.length);
    inlineScripts.slice(0, 3).forEach((s, i) => {
      console.log(`\nScript ${i + 1}:`, s.slice(0, 500).replace(/\s+/g, " "));
    });
  }
}

main().catch(console.error);

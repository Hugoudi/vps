const https = require("https");

function req(method, url, body, extraHeaders) {
  return new Promise(resolve => {
    const u = new URL(url);
    const opts = {
      hostname: u.hostname, port: 443, path: u.pathname + u.search,
      method,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124",
        "Accept": "application/json, text/javascript, */*; q=0.01",
        "Accept-Language": "pt-BR,pt;q=0.9",
        "X-Requested-With": "XMLHttpRequest",
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "Referer": "https://bllcompras.com/Process/ProcessSearchPublic?param1=0",
        ...(extraHeaders || {}),
      },
      timeout: 10000,
    };
    const r = https.request(opts, res => {
      let b = "";
      res.on("data", d => b += d);
      res.on("end", () => resolve({ status: res.statusCode, body: b.slice(0, 600), ct: res.headers["content-type"] ?? "" }));
    });
    r.on("timeout", () => { r.destroy(); resolve({ status: 0, body: "TIMEOUT", ct: "" }); });
    r.on("error", e => resolve({ status: 0, body: e.code, ct: "" }));
    if (body) r.write(body);
    r.end();
  });
}

async function main() {
  const base = "https://bllcompras.com";

  // Primeiro pega o HTML e extrai JS files
  const html = await req("GET", `${base}/Process/ProcessSearchPublic?param1=0`, null);
  const jsFiles = [];
  const re = /src="(\/[^"]+\.js[^"]*)"/gi;
  let m;
  while ((m = re.exec(html.body)) !== null) jsFiles.push(m[1]);
  console.log("JS FILES:", jsFiles.length);
  jsFiles.forEach(f => console.log(" ", f.slice(0, 80)));

  // POST nos endpoints MVC mais prováveis
  const posts = [
    ["/Process/ProcessSearchPublic",     "param1=0&descricao=computador&pagina=1&tamanhoPagina=10"],
    ["/Process/LoadPublicProcess",        "draw=1&start=0&length=10&search%5Bvalue%5D=computador"],
    ["/Process/GetPublicProcess",         "descricao=computador&pagina=1"],
    ["/Process/ProcessSearch",            "descricao=computador&pagina=1&param1=0"],
    ["/Process/ProcessSearchPublicData",  "draw=1&start=0&length=10&search%5Bvalue%5D=computador"],
    ["/Process/DataTablePublic",          "draw=1&start=0&length=10"],
    ["/Home/GetPublicProcesses",          "descricao=computador"],
    ["/Process/List",                     "descricao=computador&pagina=1"],
  ];

  console.log("\n--- POST endpoints BLL ---");
  for (const [path, body] of posts) {
    const r = await req("POST", `${base}${path}`, body);
    const isJson = r.ct.includes("json") || r.body.trim().startsWith("{") || r.body.trim().startsWith("[");
    const icon = r.status === 200 ? (isJson ? "✅ JSON" : "⚠️  HTML") : r.status === 0 ? "⛔" : "❌";
    console.log(icon, r.status, path);
    if (r.status === 200 && isJson) console.log("  >>>", r.body.slice(0, 300));
  }

  // Agora testa Betha com subdomínio da API
  console.log("\n--- Betha API subdomains ---");
  const bethaUrls = [
    "https://e-gov.betha.com.br/transparencia/api/licitacoes?pagina=1&tamanhoPagina=5",
    "https://api.betha.cloud/transparencia/licitacoes?pagina=1",
    "https://servicos.betha.cloud/transparencia/licitacoes?pagina=1",
    "https://e-gov.betha.com.br/compras21-api/v1/api/licitacoes?pagina=1",
    "https://e-gov.betha.com.br/transparencia/01037-172/licitacoes.json",
    "https://e-gov.betha.com.br/licitacoes-cloud/api/licitacoes?pagina=1",
  ];
  for (const url of bethaUrls) {
    const r = await req("GET", url, null, { Accept: "application/json" });
    const isJson = r.ct.includes("json") || r.body.trim().startsWith("{") || r.body.trim().startsWith("[");
    const icon = r.status === 200 ? (isJson ? "✅ JSON" : "⚠️  HTML") : r.status === 0 ? "⛔" : "❌";
    console.log(icon, r.status, url.replace("https://", "").slice(0, 80));
    if (r.status === 200 && isJson) console.log("  >>>", r.body.slice(0, 300));
  }
}

main().catch(console.error);

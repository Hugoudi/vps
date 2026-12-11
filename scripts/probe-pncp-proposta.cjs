/**
 * Diagnóstico completo do endpoint /contratacoes/proposta do PNCP
 * Verifica: campos de paginação, totalPaginas, tamanho das páginas
 */
const https = require("https");

function get(url) {
  return new Promise((resolve) => {
    https.get(url, {
      headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
      timeout: 15000,
    }, res => {
      const chunks = [];
      res.on("data", d => chunks.push(d));
      res.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        resolve({ status: res.statusCode, body });
      });
    })
    .on("timeout", () => resolve({ status: 0, body: "TIMEOUT" }))
    .on("error", e => resolve({ status: 0, body: e.code }));
  });
}

const BASE = "https://pncp.gov.br/api/consulta/v1";
const hoje = new Date();
const dataFim = `${hoje.getFullYear()}${String(hoje.getMonth()+1).padStart(2,"0")}${String(hoje.getDate()+90).padStart(2,"0")}`;
// Data fim = hoje + 90 dias aprox
const dataFimReal = new Date(Date.now() + 90 * 86400000);
const dataFimFmt = `${dataFimReal.getFullYear()}${String(dataFimReal.getMonth()+1).padStart(2,"0")}${String(dataFimReal.getDate()).padStart(2,"0")}`;

async function main() {
  console.log(`dataFim usado: ${dataFimFmt}`);

  // 1. Página 1 sem UF — ver estrutura completa de paginação
  console.log("\n=== /contratacoes/proposta pág 1 (sem UF) ===");
  const r1 = await get(`${BASE}/contratacoes/proposta?dataFinal=${dataFimFmt}&tamanhoPagina=50&pagina=1`);
  console.log("status:", r1.status);
  if (r1.status === 200) {
    try {
      const d = JSON.parse(r1.body);
      // Mostra todos os campos de paginação
      const paginacaoKeys = Object.keys(d).filter(k => !["data"].includes(k));
      console.log("Campos paginação:", JSON.stringify(Object.fromEntries(paginacaoKeys.map(k => [k, d[k]]))));
      console.log("data.length:", Array.isArray(d.data) ? d.data.length : "não é array");
      if (Array.isArray(d.data) && d.data.length > 0) {
        const item = d.data[0];
        console.log("Campos do item:", Object.keys(item).join(", "));
      }
    } catch (e) { console.log("parse err:", e.message, r1.body.slice(0,200)); }
  } else {
    console.log(r1.body.slice(0, 300));
  }

  // 2. Página 1 com UF=SP — ver total para estado grande
  console.log("\n=== /contratacoes/proposta pág 1 (UF=SP) ===");
  const r2 = await get(`${BASE}/contratacoes/proposta?dataFinal=${dataFimFmt}&tamanhoPagina=50&pagina=1&uf=SP`);
  console.log("status:", r2.status);
  if (r2.status === 200) {
    try {
      const d = JSON.parse(r2.body);
      const paginacaoKeys = Object.keys(d).filter(k => !["data"].includes(k));
      console.log("Campos paginação SP:", JSON.stringify(Object.fromEntries(paginacaoKeys.map(k => [k, d[k]]))));
      console.log("data.length:", Array.isArray(d.data) ? d.data.length : "não");
    } catch (e) { console.log(r2.body.slice(0,200)); }
  }

  // 3. Página 2 sem UF — confirmar que existe
  console.log("\n=== /contratacoes/proposta pág 2 (sem UF) ===");
  const r3 = await get(`${BASE}/contratacoes/proposta?dataFinal=${dataFimFmt}&tamanhoPagina=50&pagina=2`);
  console.log("status:", r3.status);
  if (r3.status === 200) {
    try {
      const d = JSON.parse(r3.body);
      const paginacaoKeys = Object.keys(d).filter(k => !["data"].includes(k));
      console.log("Campos paginação p2:", JSON.stringify(Object.fromEntries(paginacaoKeys.map(k => [k, d[k]]))));
      console.log("data.length:", Array.isArray(d.data) ? d.data.length : "não");
    } catch (e) { console.log(r3.body.slice(0,200)); }
  }

  // 4. Testa tamanhoPagina=100 — aceita?
  console.log("\n=== tamanhoPagina=100 (sem UF) ===");
  const r4 = await get(`${BASE}/contratacoes/proposta?dataFinal=${dataFimFmt}&tamanhoPagina=100&pagina=1`);
  console.log("status:", r4.status);
  if (r4.status === 200) {
    try {
      const d = JSON.parse(r4.body);
      console.log("totalRegistros:", d.totalRegistros, "data.length:", Array.isArray(d.data) ? d.data.length : "não");
    } catch {}
  } else {
    console.log(r4.body.slice(0,200));
  }
}

main().catch(console.error);

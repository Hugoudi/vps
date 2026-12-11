/**
 * Descobre os parâmetros reais que o endpoint PNCP aceita para busca com texto
 */
const https = require("https");

function get(url) {
  return new Promise((resolve) => {
    const req = https.get(url, {
      headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
      timeout: 10000,
    }, res => {
      const chunks = [];
      res.on("data", d => chunks.push(d));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("timeout", () => { req.destroy(); resolve({ status: 0, body: "TIMEOUT" }); });
    req.on("error", e => resolve({ status: 0, body: e.code }));
  });
}

const BASE = "https://pncp.gov.br/api/consulta/v1";
const hoje = new Date();
const fmt = (d) => `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,"0")}${String(d.getDate()).padStart(2,"0")}`;
const dataHoje = fmt(hoje);
const dataOntem = fmt(new Date(Date.now() - 1*86400000));
const data7dias = fmt(new Date(Date.now() - 7*86400000));

async function test(label, url) {
  const r = await get(url);
  let info = `status=${r.status}`;
  if (r.status === 200) {
    try {
      const d = JSON.parse(r.body);
      info += ` totalRegistros=${d.totalRegistros} totalPaginas=${d.totalPaginas} data.length=${Array.isArray(d.data) ? d.data.length : "?"}`;
    } catch { info += " parse_err"; }
  } else {
    info += " " + r.body.slice(0, 150).replace(/\n/g, " ");
  }
  console.log(`[${label}] ${info}`);
}

async function main() {
  // 1. publicacao com q (texto livre)
  await test("publicacao+q=computador",
    `${BASE}/contratacoes/publicacao?dataInicial=${data7dias}&dataFinal=${dataHoje}&codigoModalidadeContratacao=6&pagina=1&tamanhoPagina=10&q=computador`);

  // 2. publicacao com termoPesquisa
  await test("publicacao+termoPesquisa",
    `${BASE}/contratacoes/publicacao?dataInicial=${data7dias}&dataFinal=${dataHoje}&codigoModalidadeContratacao=6&pagina=1&tamanhoPagina=10&termoPesquisa=computador`);

  // 3. publicacao com texto
  await test("publicacao+texto",
    `${BASE}/contratacoes/publicacao?dataInicial=${data7dias}&dataFinal=${dataHoje}&codigoModalidadeContratacao=6&pagina=1&tamanhoPagina=10&texto=computador`);

  // 4. publicacao com palavrasChave
  await test("publicacao+palavrasChave",
    `${BASE}/contratacoes/publicacao?dataInicial=${data7dias}&dataFinal=${dataHoje}&codigoModalidadeContratacao=6&pagina=1&tamanhoPagina=10&palavrasChave=computador`);

  // 5. proposta com q
  const dataFimFmt = fmt(new Date(Date.now() + 90*86400000));
  await test("proposta+q=computador",
    `${BASE}/contratacoes/proposta?dataFinal=${dataFimFmt}&tamanhoPagina=50&pagina=1&q=computador`);

  // 6. proposta com texto
  await test("proposta+texto",
    `${BASE}/contratacoes/proposta?dataFinal=${dataFimFmt}&tamanhoPagina=50&pagina=1&texto=computador`);

  // 7. proposta com uf=SP (quantos resultados?)
  await test("proposta+uf=SP",
    `${BASE}/contratacoes/proposta?dataFinal=${dataFimFmt}&tamanhoPagina=50&pagina=1&uf=SP`);

  // 8. publicacao sem modalidade (aceita?)
  await test("publicacao sem modalidade",
    `${BASE}/contratacoes/publicacao?dataInicial=${dataOntem}&dataFinal=${dataHoje}&pagina=1&tamanhoPagina=10`);

  // 9. publicacao com todos os estados (sem UF), mod 6, janela 1 dia
  await test("publicacao mod6 1dia",
    `${BASE}/contratacoes/publicacao?dataInicial=${dataHoje}&dataFinal=${dataHoje}&codigoModalidadeContratacao=6&pagina=1&tamanhoPagina=50`);

  // 10. Testa se existe endpoint de busca por texto direto
  await test("contratacoes/busca",
    `${BASE}/contratacoes/busca?texto=computador&pagina=1&tamanhoPagina=10`);
}

main().catch(console.error);

/**
 * Verifica volume de licitações dos principais portais que não temos
 * Testa páginas públicas e conta registros visíveis
 */
const https = require("https");
const http  = require("http");

function get(url, extraHeaders) {
  return new Promise(resolve => {
    const lib = url.startsWith("https") ? https : http;
    const req = lib.get(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124",
        Accept: "text/html,application/json,*/*",
        "Accept-Language": "pt-BR,pt;q=0.9",
        ...(extraHeaders || {}),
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

async function main() {
  const portais = [
    // Licitanet — um dos maiores agregadores municipais do Brasil
    { nome: "LICITANET",     url: "https://www.licitanet.com.br/pesquisa-publica" },
    { nome: "LICITANET API", url: "https://www.licitanet.com.br/api/publicacoes?page=0&size=10" },

    // Licitar Digital — SP estado (centenas de municípios)
    { nome: "LICITAR_DIG",   url: "https://app2.licitardigital.com.br/pesquisa" },

    // Portal ComprasNet / PNCP já temos — mas checar API de PE eletrônico
    { nome: "PNCP_HOJE",     url: "https://pncp.gov.br/api/pncp/v1/orgaos/contratacoes?dataInicial=2026-05-07&dataFinal=2026-05-07&pagina=1&tamanhoPagina=10", },

    // Portal de Compras do Governo SP (BEC)
    { nome: "BEC_SP",        url: "https://www.bec.sp.gov.br/BEC_OC_UI/aspx/OC_ConsultaPublica.aspx" },
    { nome: "BEC_SP_API",    url: "https://www.bec.sp.gov.br/BECSP_Api/api/OC?page=1&pageSize=10" },

    // ComprasBR (agregador)
    { nome: "COMPRASBR",     url: "https://comprasbr.com.br/api/licitacoes?pagina=1&tamanhoPagina=10" },

    // Governo RS
    { nome: "COMPRAS_RS",    url: "https://www.compras.rs.gov.br/pregao/inicial" },

    // Portal transparência federal
    { nome: "COMPRAS_GOV",   url: "https://api.compras.gov.br/pessoal/v1/licitacoes?pagina=1" },

    // Licitações-e (BB — sendo migrado para PNCP)
    { nome: "LICITACOES_E",  url: "https://www.licitacoes-e.com.br/aop/pesquisa-publica.aop?method=pesquisar&tipo=2&numeroLote=&status=1" },

    // Comprasnet (SIASG federal — já coberto pelo PNCP mas checar volume)
    { nome: "COMPRASNET",    url: "https://comprasnet.gov.br/acesso.asp" },

    // Portal Nacional de Contratações — checar total de hoje
    { nome: "PNCP_TOTAL",    url: "https://pncp.gov.br/api/pncp/v1/contratacoes/publicacao?dataInicial=2026-05-07&dataFinal=2026-05-07&pagina=1&tamanhoPagina=1" },
  ];

  for (const p of portais) {
    const r = await get(p.url);
    const isJson = r.ct.includes("json") || r.body.trim().startsWith("{") || r.body.trim().startsWith("[");
    const rows = (r.body.match(/<tr/gi) ?? []).length;
    const icon = r.status === 200 ? "✅" : r.status === 0 ? "⛔" : `❌${r.status}`;
    console.log(`${icon} ${p.nome.padEnd(14)} status=${r.status} json=${isJson} rows=${rows} loc=${r.loc.slice(0,50)}`);
    if (r.status === 200 && isJson) {
      try {
        const d = JSON.parse(r.body);
        const total = d.totalRegistros ?? d.total ?? d.totalElements ?? d.count ?? d.totalItens ?? "?";
        const items = Array.isArray(d) ? d.length : (d.content ?? d.data ?? d.items ?? d.licitacoes ?? []).length;
        console.log(`   → total: ${total}, items_page: ${items}`);
        if (items > 0) console.log(`   → sample: ${r.body.slice(0,200).replace(/\s+/g," ")}`);
      } catch {}
    }
  }
}

main().catch(console.error);

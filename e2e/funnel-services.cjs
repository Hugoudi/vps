// Only third-party boundaries are simulated. App routes, auth and PostgreSQL are real.
const nativeFetch = global.fetch;
const payments = new Map();
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
global.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input.url ?? input.toString());
  if (["localhost", "127.0.0.1"].includes(url.hostname)) return nativeFetch(input, init);
  if (url.hostname === "api.mercadopago.com") {
    if (url.pathname === "/checkout/preferences") return json({ id: "fixture-preference", init_point: "https://www.mercadopago.com/fixture" });
    if (url.pathname === "/v1/payments" && init?.method === "POST") {
      const body = JSON.parse(init.body);
      const id = 90001;
      const payment = { ...body, id, status: body.token === "reject" ? "rejected" : "pending", point_of_interaction: { transaction_data: { qr_code: "fixture-pix" } } };
      payments.set(String(id), payment);
      return json(payment, 201);
    }
    const payment = payments.get(url.pathname.split("/").pop());
    return payment ? json({ ...payment, status: "approved" }) : json({ message: "not found" }, 404);
  }
  if (url.hostname === "pncp.gov.br") {
    if (url.pathname.endsWith("/contratacoes/proposta")) {
      const uf = url.searchParams.get("uf") || "RO";
      const data = uf === "AC" ? [] : [
        ["material hospitalar", "Porto Velho"],
        ["material escolar", "Porto Velho"],
        ["material hospitalar", "Ji-Paraná"],
      ].map(([objeto, cidade], index) => ({
        objetoCompra: `Aquisição de ${objeto} E2E ${uf}`,
        sequencialCompra: index + 1,
        anoCompra: 2026,
        modalidadeId: 6,
        modalidadeNome: "Pregão",
        dataPublicacaoPncp: new Date().toISOString(),
        dataEncerramentoProposta: new Date(Date.now() + 86400000 * 7).toISOString(),
        valorTotalEstimado: 1000,
        orgaoEntidade: { cnpj: "00000000000191", razaoSocial: "Prefeitura E2E" },
        unidadeOrgao: { ufSigla: uf, municipioNome: cidade },
      }));
      return json({ data, totalPaginas: 1, totalRegistros: data.length });
    }
    return json({ data: [], items: [], total: 0, totalPaginas: 0 });
  }
  if (url.hostname === "publica.cnpj.ws") return json({ razao_social: "Fornecedor E2E", estabelecimento: { estado: { sigla: "RO" }, cidade: { nome: "Porto Velho" } } });
  if (url.hostname === "brasilapi.com.br") return json({ razao_social: "Fornecedor E2E", uf: "RO", municipio: "Porto Velho" });
  if (url.hostname === "api.resend.com") return json({ id: "fixture-email" });
  if (url.hostname === "servicodados.ibge.gov.br") return json([{ nome: "Porto Velho" }, { nome: "Ji-Paraná" }]);
  throw new Error(`External service blocked in isolated E2E: ${url.hostname}`);
};

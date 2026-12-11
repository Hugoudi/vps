const BASE = "https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao"

async function fetchPage(params) {
  const url = `${BASE}?${new URLSearchParams(params).toString()}`
  const res = await fetch(url, { headers: { Accept: "application/json" } })
  const json = await res.json().catch(() => null)
  const list = Array.isArray(json) ? json : (json?.data || [])
  return { status: res.status, list, url }
}

async function main() {
  const common = {
    dataInicial: "20260301",
    dataFinal: "20260327",
    codigoModalidadeContratacao: "1",
    pagina: "1",
  }

  const testes = [
    { nome: "base", params: { ...common } },
    { nome: "uf=RO", params: { ...common, uf: "RO" } },
    { nome: "q=computador + uf=RO", params: { ...common, q: "computador", uf: "RO" } },
    { nome: "termo=computador + uf=RO", params: { ...common, termo: "computador", uf: "RO" } },
    { nome: "status=recebendo_proposta + uf=RO", params: { ...common, status: "recebendo_proposta", uf: "RO" } },
    { nome: "situacaoCompraId=1 + uf=RO", params: { ...common, situacaoCompraId: "1", uf: "RO" } },
  ]

  console.log("\n=== Verificação de fidelidade (parâmetros aceitos no endpoint) ===\n")
  for (const t of testes) {
    const r = await fetchPage(t.params)
    const roInPage = r.list.filter((x) => (x.unidadeOrgao?.ufSigla || x.orgaoEntidade?.ufSigla || "") === "RO").length
    const hasComputador = r.list.filter((x) => String(x.objetoCompra || "").toLowerCase().includes("computador")).length
    console.log(`${t.nome}: status=${r.status}, itens=${r.list.length}, roNaPagina=${roInPage}, comTermoComputadorNaPagina=${hasComputador}`)
  }

  console.log("\nObservação: se parâmetros q/status não alterarem a contagem, o backend precisa filtrar localmente para ser fiel à UI do portal.")
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})

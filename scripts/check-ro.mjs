const hoje = new Date()
const ini = new Date()
ini.setDate(ini.getDate() - 30)

const y = (d) => d.toISOString().slice(0, 10).replace(/-/g, "")
const dataInicial = y(ini)
const dataFinal = y(hoje)

let total = 0
let ro = 0

for (const modalidade of [1,2,3,4,5,6,7,8,9]) {
  for (let pagina = 1; pagina <= 2; pagina++) {
    const url = `https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao?dataInicial=${dataInicial}&dataFinal=${dataFinal}&codigoModalidadeContratacao=${modalidade}&pagina=${pagina}`
    const res = await fetch(url, { headers: { Accept: "application/json" } }).catch(() => null)
    if (!res || !res.ok) break
    const data = await res.json().catch(() => null)
    const list = Array.isArray(data) ? data : (data?.data || [])
    if (!list.length) break

    total += list.length
    ro += list.filter((x) => (x.unidadeOrgao?.ufSigla || x.orgaoEntidade?.ufSigla || "") === "RO").length

    if (list.length < 10) break
  }
}

console.log({ total, ro, dataInicial, dataFinal })

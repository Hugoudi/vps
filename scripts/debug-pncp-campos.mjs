/**
 * Debug: Verificar quais campos o PNCP retorna
 */

const BASE_API = "https://pncp.gov.br/api/consulta/v1"

function toYYYYMMDD(date) {
  return date.toISOString().slice(0, 10).replace(/-/g, "")
}

async function debugCamposPNCP() {
  console.log("\n🔍 Verificando campos retornados pela API do PNCP...\n")
  
  const hoje = new Date()
  const inicio = new Date(hoje)
  inicio.setDate(inicio.getDate() - 7)
  
  const dataInicial = toYYYYMMDD(inicio)
  const dataFinal = toYYYYMMDD(hoje)
  
  const url = `${BASE_API}/contratacoes/publicacao?dataInicial=${dataInicial}&dataFinal=${dataFinal}&codigoModalidadeContratacao=1&pagina=1`
  
  console.log(`URL: ${url}\n`)
  
  const res = await fetch(url, { headers: { Accept: "application/json" } })
  const data = await res.json()
  const lista = Array.isArray(data) ? data : (data?.data || [])
  
  if (lista.length > 0) {
    const primeira = lista[0]
    
    console.log("📋 PRIMEIRA LICITAÇÃO - ESTRUTURA COMPLETA:")
    console.log("═".repeat(60))
    console.log(JSON.stringify(primeira, null, 2))
    console.log("═".repeat(60))
    
    console.log("\n📊 CAMPOS DISPONÍVEIS:")
    Object.keys(primeira).forEach(campo => {
      const valor = primeira[campo]
      const tipo = Array.isArray(valor) ? 'array' : typeof valor
      console.log(`   ${campo.padEnd(40)} [${tipo}]`)
    })
  }
}

debugCamposPNCP().catch(console.error)

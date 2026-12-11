// Debug: testa APIs do SICONFI/CAPAG para um CNPJ conhecido
// Uso: node scripts/debug-capag.mjs [CNPJ]
// Exemplo: node scripts/debug-capag.mjs 45591031000138

const cnpj = process.argv[2] || "45591031000138"; // Prefeitura de Campinas (exemplo)

async function fetchJson(url, label) {
  console.log(`\n[${label}] GET ${url}`);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    console.log(`  Status: ${res.status}`);
    if (!res.ok) return null;
    const d = await res.json();
    const items = d?.items ?? d;
    const count = Array.isArray(items) ? items.length : (typeof items === 'object' ? Object.keys(items).length : 1);
    console.log(`  Itens retornados: ${count}`);
    if (Array.isArray(items) && items.length > 0) {
      console.log(`  Primeiro item:`, JSON.stringify(items[0], null, 2).substring(0, 400));
    }
    return d;
  } catch (e) {
    console.log(`  ERRO: ${e.message}`);
    return null;
  }
}

async function main() {
  console.log(`=== DEBUG CAPAG para CNPJ: ${cnpj} ===`);

  // 1. BrasilAPI
  await fetchJson(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, "BrasilAPI CNPJ");

  // 2. SICONFI ente
  const enteData = await fetchJson(`https://apidatalake.tesouro.gov.br/ords/siconfi/tt/entes?cnpj=${cnpj}`, "SICONFI Entes");
  
  const todosEntes = enteData?.items ?? [];
  console.log(`  Total de entes na API: ${todosEntes.length}`);

  // Filtra pelo CNPJ (apenas dígitos)
  const matching = todosEntes.filter(i => i.cnpj?.replace(/\D/g, '') === cnpj);
  console.log(`  Entes com CNPJ ${cnpj}: ${matching.length}`);

  if (!matching.length) {
    console.log("\n❌ CNPJ não encontrado no SICONFI. Pode ser órgão federal ou sem cadastro.");
    return;
  }

  const ente = matching.sort((a, b) => b.exercicio - a.exercicio)[0];
  console.log(`\n✅ Ente encontrado: ${ente.ente ?? ente.nome_ente} | cod_ibge: ${ente.cod_ibge} | esfera: ${ente.esfera} | exercicio: ${ente.exercicio}`);

  const { cod_ibge, esfera, exercicio } = ente;

  // 3. MSC — tenta ano atual e 2 anos anteriores
  let mscOk = false;
  for (const ano of [exercicio, exercicio - 1, exercicio - 2]) {
    const mscUrl = `https://apidatalake.tesouro.gov.br/ords/siconfi/tt/msc_macro?an_exercicio=${ano}&in_periodicidade=A&nr_periodo=1&co_tipo_demonstrativo=MSC&no_municipio=&co_municipio=${cod_ibge}&co_estado_ibge=&tp_ente=*&co_esfera=*`;
    const msc = await fetchJson(mscUrl, `SICONFI MSC ano=${ano}`);
    if (msc?.items?.length) {
      const cols = [...new Set(msc.items.map(i => i.col_cod))].filter(Boolean);
      console.log(`  Colunas disponíveis: ${cols.join(", ")}`);
      mscOk = true;
      break;
    }
  }

  // 4. RGF - testa todos os períodos e esferas
  for (const ef of ["M", "E", "D", "F"]) {
    for (const periodo of [3, 2, 1]) {
      const rgfUrl = `https://apidatalake.tesouro.gov.br/ords/siconfi/tt/rgf?an_exercicio=${exercicio}&in_periodicidade=Q&nr_periodo=${periodo}&co_tipo_demonstrativo=RGF&no_anexo=RGF-Anexo02&co_esfera=${ef}&co_poder=E&id_ente=${cod_ibge}`;
      const rgf = await fetchJson(rgfUrl, `RGF esfera=${ef} periodo=${periodo}`);
      if (rgf?.items?.length) {
        const contas = [...new Set(rgf.items.map(i => `${i.cod_conta}|${i.conta?.substring(0, 40)}`))];
        console.log(`  >>> ENCONTROU DADOS! Contas: ${contas.slice(0, 5).join(" / ")}`);
        const colunas = [...new Set(rgf.items.map(i => i.coluna))];
        console.log(`  Colunas: ${colunas.join(", ")}`);
        break;
      }
    }
  }

  // 5. Endpoint CAPAG direto (se existir)
  await fetchJson(`https://apidatalake.tesouro.gov.br/ords/siconfi/tt/capacidade_pagamento?id_ente=${cod_ibge}`, "CAPAG direto (id_ente)");
  await fetchJson(`https://apidatalake.tesouro.gov.br/ords/siconfi/tt/capag?co_municipio=${cod_ibge}`, "CAPAG direto (co_municipio)");
}

main();

/**
 * Conta quantas empresas tem email no periodo 01/06 a 04/06/2026
 * Busca contratos PNCP e enriquece com ReceitaWS
 */

const DIAS = ["2026-06-01", "2026-06-02", "2026-06-03", "2026-06-04"];
const DELAY_MS = 400; // delay entre requisicoes ReceitaWS

async function fetchContratosDoDia(dataStr) {
  const dataFmt = dataStr.replace(/-/g, "");
  const url = `https://pncp.gov.br/api/consulta/v1/contratos?dataInicial=${dataFmt}&dataFinal=${dataFmt}&pagina=1&tamanhoPagina=100`;
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return { total: 0, cnpjs: [] };
    const j = await res.json().catch(() => null);
    const items = j?.data ?? [];
    const cnpjs = [...new Set(items.map(c => c.niFornecedor?.replace(/\D/g, "")).filter(Boolean))];
    return { total: j?.totalRegistros ?? items.length, cnpjs };
  } catch { return { total: 0, cnpjs: [] }; }
}

async function enrichCnpj(cnpj) {
  try {
    const res = await fetch(`https://receitaws.com.br/v1/cnpj/${cnpj}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const d = await res.json();
    if (d.status === "ERROR") return null;
    return { email: d.email || null, nome: d.nome || null };
  } catch { return null; }
}

async function main() {
  console.log("=== Buscando contratos PNCP 01-04/06/2026 ===\n");

  let totalContratos = 0;
  let todosCnpjs = [];

  for (const dia of DIAS) {
    const { total, cnpjs } = await fetchContratosDoDia(dia);
    console.log(`${dia}: ${total} contratos, ${cnpjs.length} CNPJs unicos`);
    totalContratos += total;
    todosCnpjs = todosCnpjs.concat(cnpjs);
  }

  // Remove duplicados entre dias
  const cnpjsUnicos = [...new Set(todosCnpjs)];
  console.log(`\nTotal contratos: ${totalContratos}`);
  console.log(`CNPJs unicos (todos os dias): ${cnpjsUnicos.length}`);

  // Para nao demorar horas, processa ate 150 CNPJs (amostra significativa)
  const MAX_CNJPS = 150;
  const amostra = cnpjsUnicos.slice(0, MAX_CNJPS);
  console.log(`\nConsultando ReceitaWS para ${amostra.length} CNPJs...`);

  let comEmail = 0;
  let semEmail = 0;
  let erro = 0;

  for (let i = 0; i < amostra.length; i++) {
    const cnpj = amostra[i];
    const d = await enrichCnpj(cnpj);
    if (d === null) { erro++; }
    else if (d.email) { comEmail++; }
    else { semEmail++; }

    process.stdout.write(`  ${i + 1}/${amostra.length} | email=${comEmail} sem=${semEmail} erro=${erro}\r`);
    await new Promise(r => setTimeout(r, DELAY_MS));
  }

  const totalProcessados = comEmail + semEmail;
  const taxaEmail = totalProcessados > 0 ? Math.round((comEmail / totalProcessados) * 100) : 0;

  console.log(`\n\n=== RESULTADO (amostra de ${amostra.length} CNPJs) ===`);
  console.log(`Com email:    ${comEmail} (${taxaEmail}%)`);
  console.log(`Sem email:    ${semEmail}`);
  console.log(`Erro/busca:   ${erro}`);
  console.log(`\nEstimativa para ${cnpjsUnicos.length} CNPJs:`);
  console.log(`  ~${Math.round((comEmail / amostra.length) * cnpjsUnicos.length)} empresas com email`);
  console.log(`  ~${Math.round((semEmail / amostra.length) * cnpjsUnicos.length)} empresas sem email`);
}

main().catch(console.error);

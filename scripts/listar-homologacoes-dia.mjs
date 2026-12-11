/**
 * Lista as 10 primeiras homologações do dia no PNCP com dados dos licitantes
 * Uso: node scripts/listar-homologacoes-dia.mjs [data] [uf]
 * Ex:  node scripts/listar-homologacoes-dia.mjs 2026-05-27
 *      node scripts/listar-homologacoes-dia.mjs 2026-05-27 SP
 */

const args = process.argv.slice(2);
const dataArg = args[0];
const ufArg = args[1]?.toUpperCase() ?? "";

function toYYYYMMDD(d) {
  return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,"0")}${String(d.getDate()).padStart(2,"0")}`;
}

function fmtCnpj(v) {
  return v?.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") ?? "—";
}

function fmtCurrency(v) {
  if (v == null) return "—";
  return Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

const hoje = new Date();
const data = dataArg
  ? toYYYYMMDD(new Date(dataArg + "T12:00:00"))
  : toYYYYMMDD(hoje);

let url = `https://pncp.gov.br/api/consulta/v1/contratos?dataInicial=${data}&dataFinal=${data}&pagina=1&tamanhoPagina=10`;
if (ufArg) url += `&uf=${ufArg}`;

console.log(`\n🔍 Buscando homologações de ${dataArg ?? hoje.toLocaleDateString("pt-BR")}${ufArg ? ` · UF: ${ufArg}` : ""}...\n`);

try {
  const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  const json = await res.json();

  if (!res.ok) {
    console.error("Erro da API:", json);
    process.exit(1);
  }

  const contratos = json.data ?? [];
  const total = json.totalRegistros ?? contratos.length;

  console.log(`📋 Total de homologações no período: ${total.toLocaleString("pt-BR")}`);
  console.log(`📄 Exibindo primeiros ${contratos.length} resultados\n`);
  console.log("=".repeat(80));

  contratos.forEach((c, i) => {
    const cnpjFmt = fmtCnpj(c.niFornecedor);
    const uf = c.unidadeOrgao?.ufSigla ?? "";
    const municipio = c.unidadeOrgao?.municipioNome ?? "";
    const orgao = c.orgaoEntidade?.razaoSocial ?? "—";
    const objeto = c.objetoContrato ?? "—";
    const valor = fmtCurrency(c.valorGlobal);
    const vigFim = c.dataVigenciaFim ? new Date(c.dataVigenciaFim + "T12:00:00").toLocaleDateString("pt-BR") : "—";
    const modalidade = c.tipoContrato?.nome ?? "—";
    const processo = c.processo ?? "—";

    console.log(`\n#${i + 1} LICITANTE`);
    console.log(`   Nome:       ${c.nomeRazaoSocialFornecedor ?? "—"}`);
    console.log(`   CNPJ:       ${cnpjFmt}`);
    console.log(`\n   CONTRATO`);
    console.log(`   Órgão:      ${orgao}`);
    console.log(`   Local:      ${municipio}/${uf}`);
    console.log(`   Objeto:     ${objeto.length > 100 ? objeto.substring(0, 97) + "..." : objeto}`);
    console.log(`   Tipo:       ${modalidade}`);
    console.log(`   Valor:      ${valor}`);
    console.log(`   Vigência:   até ${vigFim}`);
    console.log(`   Processo:   ${processo}`);
    if (c.numeroControlePNCP) {
      console.log(`   PNCP:       https://pncp.gov.br/app/contratos/${c.numeroControlePNCP}`);
    }
    console.log("-".repeat(80));
  });

  console.log(`\n✅ Busca concluída. ${total.toLocaleString("pt-BR")} homologações no total.`);
  console.log(`💡 Para buscar próxima página: node scripts/listar-homologacoes-dia.mjs ${dataArg ?? ""} [uf]`);

} catch (err) {
  console.error("❌ Erro:", err.message);
  process.exit(1);
}

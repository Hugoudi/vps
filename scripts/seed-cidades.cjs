/**
 * Popula a tabela Cidade com todos os municípios do IBGE.
 * Busca da API do IBGE e insere no banco.
 */
const { PrismaClient } = require("@prisma/client");
const { randomUUID } = require("crypto");

const prisma = new PrismaClient();

// Capitais por UF
const CAPITAIS = {
  AC: "Rio Branco", AL: "Maceió", AP: "Macapá", AM: "Manaus", BA: "Salvador",
  CE: "Fortaleza", DF: "Brasília", ES: "Vitória", GO: "Goiânia", MA: "São Luís",
  MT: "Cuiabá", MS: "Campo Grande", MG: "Belo Horizonte", PA: "Belém",
  PB: "João Pessoa", PR: "Curitiba", PE: "Recife", PI: "Teresina", RJ: "Rio de Janeiro",
  RN: "Natal", RS: "Porto Alegre", RO: "Porto Velho", RR: "Boa Vista",
  SC: "Florianópolis", SP: "São Paulo", SE: "Aracaju", TO: "Palmas",
};

async function main() {
  console.log("Buscando municípios do IBGE...");
  const resp = await fetch("https://servicodados.ibge.gov.br/api/v1/localidades/municipios", {
    signal: AbortSignal.timeout(30000),
  });
  const municipios = await resp.json();
  console.log(`Total: ${municipios.length} municípios`);

  // Deleta registros existentes (se houver)
  const existing = await prisma.cidade.count();
  if (existing > 0) {
    console.log(`Removendo ${existing} registros existentes...`);
    await prisma.cidade.deleteMany({});
  }

  // Insere em lotes de 500
  const BATCH = 500;
  for (let i = 0; i < municipios.length; i += BATCH) {
    const slice = municipios.slice(i, i + BATCH);
    const data = slice.map((m) => {
      const uf = m.microrregiao?.mesorregiao?.UF?.sigla ?? m["regiao-imediata"]?.["regiao-intermediaria"]?.UF?.sigla ?? "";
      const nome = m.nome;
      const capital = CAPITAIS[uf] === nome;
      return {
        id: randomUUID(),
        codigoIbge: String(m.id),
        nome,
        uf,
        capital,
      };
    }).filter((c) => c.uf);
    await prisma.cidade.createMany({ data, skipDuplicates: true });
    console.log(`  Inseridos ${Math.min(i + BATCH, municipios.length)}/${municipios.length}`);
  }

  const total = await prisma.cidade.count();
  console.log(`✅ Total de cidades cadastradas: ${total}`);

  // Verifica por UF
  const porUf = await prisma.cidade.groupBy({ by: ["uf"], _count: { _all: true }, orderBy: { uf: "asc" } });
  console.log("Por UF:", porUf.map((u) => `${u.uf}:${u._count._all}`).join(" "));

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error("ERRO:", e.message);
  process.exit(1);
});

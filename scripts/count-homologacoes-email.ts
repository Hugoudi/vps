import { prisma } from "../lib/db";

async function main() {
  const total = await prisma.pncpContratoCache.count();
  const comEmail = await prisma.pncpContratoCache.count({
    where: { emailFornecedor: { not: null } },
  });
  const semEmail = total - comEmail;
  const percentual = total > 0 ? ((comEmail / total) * 100).toFixed(1) : "0";

  console.log(`\n=== Homologações PNCP (PncpContratoCache) ===`);
  console.log(`Total de contratos no banco:  ${total.toLocaleString()}`);
  console.log(`Com email do fornecedor:      ${comEmail.toLocaleString()}`);
  console.log(`Sem email do fornecedor:      ${semEmail.toLocaleString()}`);
  console.log(`Percentual com email:           ${percentual}%`);

  // Também verifica por UF (top 10)
  const porUf = await prisma.pncpContratoCache.groupBy({
    by: ["ufOrgao"],
    _count: { id: true },
    where: { emailFornecedor: { not: null } },
    orderBy: { _count: { id: "desc" } },
    take: 10,
  });

  console.log(`\n=== Top 10 UFs (com email) ===`);
  porUf.forEach((item) => {
    console.log(`  ${item.ufOrgao ?? "XX"}: ${item._count.id.toLocaleString()}`);
  });

  // Verifica datas mais recentes
  const maisRecente = await prisma.pncpContratoCache.findFirst({
    orderBy: { dataPublicacao: "desc" },
    select: { dataPublicacao: true },
  });
  const maisAntiga = await prisma.pncpContratoCache.findFirst({
    orderBy: { dataPublicacao: "asc" },
    select: { dataPublicacao: true },
  });

  console.log(`\n=== Período dos dados ===`);
  console.log(`  Mais recente: ${maisRecente?.dataPublicacao?.toISOString().split("T")[0] ?? "N/A"}`);
  console.log(`  Mais antiga:  ${maisAntiga?.dataPublicacao?.toISOString().split("T")[0] ?? "N/A"}`);
}

main()
  .catch((e) => console.error(e))
  .finally(() => prisma.$disconnect());

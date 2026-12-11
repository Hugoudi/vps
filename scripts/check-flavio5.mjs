const { prisma } = await import("../lib/db.ts");
const org = await prisma.organization.findFirst({
  where: { name: { contains: "FLAVIO", mode: "insensitive" } },
  include: { company: true },
});
const cnpj = (org.company?.cnpj ?? "").replace(/\D/g, "");
console.log("cnpj:", cnpj);
const contratos = await prisma.pncpContratoCache.findMany({
  where: { cnpjFornecedor: cnpj },
  select: { objeto: true, nomeOrgao: true, valorGlobal: true, dataPublicacao: true },
  orderBy: { dataPublicacao: "desc" },
  take: 10,
});
console.log(`\nCONTRATOS DO CNPJ NO PNCP (${contratos.length}):`);
for (const c of contratos)
  console.log(`  ${c.dataPublicacao?.toISOString().slice(0,10)} | R$${c.valorGlobal ?? "?"} | ${c.nomeOrgao?.slice(0,35)} | ${(c.objeto ?? "").slice(0,70)}`);
await prisma.$disconnect();

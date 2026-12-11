const { prisma } = await import("../lib/db.ts");
// o que o CNPJ dele homologou de verdade (cache PNCP)
const cnpj = "49105353000153"; // 49.105.353 FLAVIO... pega o cnpj real
const org = await prisma.organization.findFirst({ where: { name: { contains: "FLAVIO", mode: "insensitive" } }, include: { company: true, user: { take: 1 } } });
const cnpjReal = org.company?.cnpj ?? org.user[0]?.email ?? "?";
console.log("cnpj:", cnpjReal);
const contratos = await prisma.pncpContratoCache.findMany({
  where: { fornecedorCnpj: cnpjReal },
  select: { objeto: true, orgaoNome: true, valorGlobal: true, dataPublicacao: true },
  orderBy: { dataPublicacao: "desc" },
  take: 10,
});
console.log(`\nCONTRATOS HOMOLOGADOS NO PNCP (${contratos.length}):`);
for (const c of contratos)
  console.log(`  ${c.dataPublicacao?.toISOString().slice(0,10)} | R$${c.valorGlobal} | ${c.orgaoNome?.slice(0,38)} | ${(c.objeto ?? "").slice(0,65)}`);
await prisma.$disconnect();

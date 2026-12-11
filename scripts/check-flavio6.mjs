const { prisma } = await import("../lib/db.ts");
const cnpj = "49105353000153";
const contratos = await prisma.pncpContratoCache.findMany({
  where: { cnpjFornecedor: cnpj },
  select: { objeto: true, nomeOrgao: true, valorGlobal: true, dataPublicacao: true },
  orderBy: { dataPublicacao: "desc" },
  take: 15,
});
console.log(`CONTRATOS DO FLAVIO NO PNCP (${contratos.length}):`);
for (const c of contratos)
  console.log(`  ${c.dataPublicacao?.toISOString().slice(0,10)} | R$${c.valorGlobal ?? "?"} | ${c.nomeOrgao?.slice(0,35)} | ${(c.objeto ?? "").slice(0,70)}`);
await prisma.$disconnect();

const { prisma } = await import("../lib/db.ts");
const journeys = await prisma.whatsJourney.findMany({
  include: { organization: { include: { pncpKeyword: { where: { isActive: true } }, company: true, user: { take: 1 } } } },
});
for (const j of journeys) {
  const o = j.organization;
  const cnpj = (o.company?.cnpj ?? "").replace(/\D/g, "");
  // contratos do CNPJ no PNCP = o que a empresa vende de verdade
  const contratos = cnpj ? await prisma.pncpContratoCache.findMany({
    where: { cnpjFornecedor: cnpj },
    select: { objeto: true },
    take: 5, orderBy: { dataPublicacao: "desc" },
  }) : [];
  console.log("═".repeat(66));
  console.log(`${o.name} | cnpj=${cnpj || "?"} | empresa=${o.company?.razaoSocial ?? "-"} cnae=${o.company?.cnae ?? "-"}`);
  console.log(`KEYWORDS (${o.pncpKeyword.length}): ${JSON.stringify(o.pncpKeyword.map(k => k.keyword))}`);
  console.log(`VENDE (contratos PNCP):`);
  for (const c of contratos) console.log(`   • ${(c.objeto ?? "").slice(0, 80)}`);
  if (!contratos.length) console.log("   (nenhum contrato no cache)");
  const ed = j.edital ? JSON.parse(j.edital) : null;
  console.log(`ÂNCORA JORNADA: ${ed?.orgao ?? "-"} | ${(ed?.objeto ?? "").slice(0, 60)} | prazo=${ed?.prazo?.slice(0,10)}`);
}
await prisma.$disconnect();

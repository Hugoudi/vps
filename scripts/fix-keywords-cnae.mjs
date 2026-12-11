const { prisma } = await import("../lib/db.ts");
const SETS = {
  "MIRIAM":    null, // já corretas (material elétrico)
  "M&M":       null, // já corretas (informática)
  "arrf":      ["medicamentos","farmacêutico","material hospitalar","cosméticos","perfumaria"],
  "GLL":       ["alimentos","gêneros alimentícios","mercearia","higiene","limpeza","material de copa","material de cozinha"],
  "K. M.":     ["material escolar","material didático","caderno","lápis","caneta","borracha","régua","apostila","livro"],
  "CIDADE":    ["jornal","veiculação de publicidade","veiculação","publicidade","publicação","livro","conteúdo digital"],
};
for (const [nome, kws] of Object.entries(SETS)) {
  if (!kws) continue;
  const org = await prisma.organization.findFirst({ where: { name: { contains: nome, mode: "insensitive" } }, include: { pncpKeyword: true } });
  await prisma.pncpKeyword.updateMany({ where: { organizationId: org.id }, data: { isActive: false } });
  let on = 0;
  for (const kw of kws) {
    const ex = org.pncpKeyword.find(k => k.keyword.toLowerCase() === kw.toLowerCase());
    if (ex) await prisma.pncpKeyword.update({ where: { id: ex.id }, data: { isActive: true } });
    else await prisma.pncpKeyword.create({ data: { organizationId: org.id, keyword: kw, isActive: true } });
    on++;
  }
  const finais = await prisma.pncpKeyword.findMany({ where: { organizationId: org.id, isActive: true }, select: { keyword: true } });
  console.log(`${org.name.slice(0,44).padEnd(45)} → ${JSON.stringify(finais.map(k=>k.keyword))}`);
}
await prisma.$disconnect();

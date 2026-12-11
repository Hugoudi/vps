const { prisma } = await import("../lib/db.ts");
const NOVAS = ["divulgação de mídia","mídia online","mídia impressa","publicidade institucional","agência de publicidade","social media","tráfego pago","campanha publicitária"];
const org = await prisma.organization.findFirst({ where: { name: { contains: "FLAVIO", mode: "insensitive" } }, include: { pncpKeyword: true } });
// desativa todas as antigas
const des = await prisma.pncpKeyword.updateMany({ where: { organizationId: org.id }, data: { isActive: false } });
// cria as novas (skip se já existir igual)
let criadas = 0;
for (const kw of NOVAS) {
  const existe = org.pncpKeyword.find(k => k.keyword.toLowerCase() === kw.toLowerCase());
  if (existe) { await prisma.pncpKeyword.update({ where: { id: existe.id }, data: { isActive: true, uf: "GO" } }); criadas++; continue; }
  await prisma.pncpKeyword.create({ data: { organizationId: org.id, keyword: kw, uf: "GO", isActive: true } });
  criadas++;
}
console.log(`${org.name}: ${des.count} desativadas, ${criadas} novas ativas (uf=GO)`);
const finais = await prisma.pncpKeyword.findMany({ where: { organizationId: org.id, isActive: true } });
console.log("ativas agora:", JSON.stringify(finais.map(k => k.keyword)));
await prisma.$disconnect();

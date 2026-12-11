const { prisma } = await import("../lib/db.ts");
const org = await prisma.organization.findFirst({
  where: { name: { contains: "FLAVIO", mode: "insensitive" } },
  include: { pncpKeyword: true },
});
const ativas = org.pncpKeyword.filter(k => k.isActive);
console.log("KEYWORDS:", org.pncpKeyword.length, "total |", ativas.length, "ativas");
const uniq = [...new Set(ativas.map(k => k.keyword))];
console.log("ativas únicas:", JSON.stringify(uniq));
await prisma.$disconnect();

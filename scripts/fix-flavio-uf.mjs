const { prisma } = await import("../lib/db.ts");
const org = await prisma.organization.findFirst({ where: { name: { contains: "FLAVIO", mode: "insensitive" } } });
const r = await prisma.pncpKeyword.updateMany({
  where: { organizationId: org.id, isActive: true },
  data: { uf: null, cidade: null },
});
console.log(`${r.count} keywords do Flavio agora são NACIONAIS (uf=null)`);
await prisma.$disconnect();

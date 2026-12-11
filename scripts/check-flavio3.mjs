const { prisma } = await import("../lib/db.ts");
const org = await prisma.organization.findFirst({ where: { name: { contains: "FLAVIO", mode: "insensitive" } } });
const bids = await prisma.bid.findMany({ where: { organizationId: org.id }, select: { title: true, orgao: true, bidStatus: true, valorHomologado: true } });
for (const b of bids) console.log(`${b.bidStatus} | ${(b.title ?? "").slice(0,80)} | ${b.orgao} | R$${b.valorHomologado}`);
const c = await prisma.company.findFirst({ where: { organizationId: org.id } });
console.log("\nempresa:", c?.razaoSocial, "|", c?.cnae, c?.cidade, c?.uf);
await prisma.$disconnect();

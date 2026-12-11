const { prisma } = await import("../lib/db.ts");
const kws = await prisma.pncpKeyword.findMany({
  where: { isActive: true, organization: { status: { in: ["TRIAL","ACTIVE"] } } },
  select: { uf: true, organization: { select: { name: true, status: true } } },
});
const ufs = new Map();
for (const k of kws) ufs.set(k.uf ?? "NACIONAL", (ufs.get(k.uf ?? "NACIONAL") ?? 0) + 1);
console.log("UFs das keywords ativas:", JSON.stringify(Object.fromEntries(ufs)));
console.log("total keywords ativas:", kws.length);
await prisma.$disconnect();

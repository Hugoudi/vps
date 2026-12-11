const { prisma } = await import("../lib/db.ts");
const orgs = await prisma.organization.findMany({
  where: { mpInvoiceUrl: { not: null } },
  select: { id: true, name: true, status: true, updatedAt: true, mpInvoiceUrl: true, user: { select: { email: true }, take: 1 } },
  orderBy: { updatedAt: "desc" },
});
console.log(`ORGS COM PREFERÊNCIA DE CHECKOUT CRIADA: ${orgs.length}`);
for (const o of orgs)
  console.log(`  ${o.name.slice(0,44).padEnd(45)} [${o.status.padEnd(9)}] upd:${o.updatedAt.toISOString().slice(5,16)} ${o.user[0]?.email ?? ""}`);
// e status de quem está TRIAL/SUSPENDED com trialEndsAt passado
const susp = await prisma.organization.count({ where: { status: "SUSPENDED" } });
console.log("\ntotal SUSPENDED:", susp);
await prisma.$disconnect();

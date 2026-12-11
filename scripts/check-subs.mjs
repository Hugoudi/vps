const { prisma } = await import("../lib/db.ts");
const orgs = await prisma.organization.findMany({
  where: { OR: [{ mpCustomerId: { not: null } }, { mpSubscriptionId: { not: null } }] },
  select: { name: true, status: true, mpCustomerId: true, mpSubscriptionId: true, plan: true, updatedAt: true, user: { select: { email: true }, take: 1 } },
  orderBy: { updatedAt: "desc" },
});
console.log(`ORGS COM REGISTRO MP ANTIGO (customer/subscription): ${orgs.length}`);
for (const o of orgs)
  console.log(`  ${o.name.slice(0,42).padEnd(43)} [${o.status.padEnd(9)}] plan=${o.plan} sub=${o.mpSubscriptionId ?? "-"} upd:${o.updatedAt.toISOString().slice(5,10)} ${o.user[0]?.email ?? ""}`);
await prisma.$disconnect();

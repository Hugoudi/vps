const { prisma } = await import("../lib/db.ts");
const hoje = new Date(); hoje.setHours(0,0,0,0);
const ontem = new Date(hoje.getTime() - 86400e3);

const [notHoje, notOntem] = await Promise.all([
  prisma.pncpNotification.count({ where: { createdAt: { gte: hoje } } }),
  prisma.pncpNotification.count({ where: { createdAt: { gte: ontem, lt: hoje } } }),
]);
console.log(`notificações criadas: ontem=${notOntem} hoje=${notHoje}`);

const ultimas = await prisma.pncpNotification.findMany({
  orderBy: { createdAt: "desc" }, take: 5,
  select: { createdAt: true, keyword: true, organization: { select: { name: true } } },
});
console.log("\núltimas 5 notifs:");
for (const n of ultimas)
  console.log(`  ${n.createdAt.toISOString().slice(5,16)} | ${n.organization.name.slice(0,35).padEnd(36)} kw=${n.keyword}`);

// digest de hoje (email:delivered com campanha digest?)
const dig = await prisma.funnelEvent.findMany({
  where: { createdAt: { gte: hoje }, event: "email:delivered", campaignId: { not: null } },
  select: { email: true, campaignId: true },
  take: 20,
});
console.log(`\nemails com campanha hoje: ${dig.length}`);
await prisma.$disconnect();

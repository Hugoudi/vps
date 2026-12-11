const { prisma } = await import("../lib/db.ts");
const u = await prisma.user.findFirst({ where: { email: "miriamsuzanamoretti@gmail.com" }, include: { organization: true } });
const org = u.organization;

console.log(`org=${org.name} status=${org.status} trialEnds=${org.trialEndsAt?.toISOString().slice(0,10)}`);

// eventos últimos 5 dias
const desde = new Date(Date.now() - 5 * 86400e3);
const evs = await prisma.funnelEvent.findMany({
  where: { OR: [{ email: u.email }, { organizationId: org.id }], createdAt: { gte: desde } },
  orderBy: { createdAt: "desc" },
});
console.log(`\n══ EVENTOS 5 DIAS (${evs.length})`);
for (const e of evs)
  console.log(`  ${e.createdAt.toISOString().slice(5,16)} | ${e.event.padEnd(22)} ${e.path ?? ""}`);

// magic link clicado?
const magic = await prisma.signupToken.findMany({
  where: { data: { path: ["email"], equals: u.email }, usedAt: { not: null } },
  select: { usedAt: true, createdAt: true },
  orderBy: { usedAt: "desc" }, take: 5,
});
console.log(`\n══ MAGIC LINKS USADOS (${magic.length})`);
for (const m of magic) console.log(`  criado=${m.createdAt.toISOString().slice(5,16)} usado=${m.usedAt.toISOString().slice(5,16)}`);

// uso real
const [bids, props, ai] = await Promise.all([
  prisma.bid.count({ where: { organizationId: org.id, createdAt: { gte: desde } } }),
  prisma.proposal.count({ where: { organizationId: org.id, createdAt: { gte: desde } } }),
  prisma.aiUsageLog.count({ where: { organizationId: org.id, createdAt: { gte: desde } } }),
]);
console.log(`\n══ USO REAL 5d: bids=${bids} proposals=${props} ai=${ai}`);
await prisma.$disconnect();

const { prisma } = await import("../lib/db.ts");
const hoje = new Date(); hoje.setHours(0,0,0,0);

const evs = await prisma.funnelEvent.findMany({
  where: { createdAt: { gte: hoje }, OR: [
    { event: { startsWith: "app:" } },
    { event: { startsWith: "checkout" } },
    { event: { startsWith: "onboarding" } },
    { event: { contains: "login" } },
    { event: { contains: "magic" } },
    { event: "signup:complete" },
    { event: { startsWith: "payment" } },
  ]},
  orderBy: { createdAt: "desc" },
  include: { organization: { select: { name: true } } },
});
console.log(`══ APP/CONTA HOJE: ${evs.length} eventos`);
for (const e of evs)
  console.log(`  ${e.createdAt.toISOString().slice(11,16)} | ${(e.organization?.name ?? e.email ?? "?").slice(0,38).padEnd(40)} ${e.event} ${e.path ?? ""}`);

// sessões hoje (qualquer evento de sessão autenticada)
const sess = await prisma.funnelEvent.groupBy({
  by: ["email"],
  where: { createdAt: { gte: hoje }, event: { startsWith: "app:" } },
  _count: true,
});

// bids/proposals criados hoje (uso real)
const hojeBids = await prisma.bid.count({ where: { createdAt: { gte: hoje } } });
const hojeProp = await prisma.proposal.count({ where: { createdAt: { gte: hoje } } });
const hojeAi = await prisma.aiUsageLog.count({ where: { createdAt: { gte: hoje } } });
console.log(`\n══ USO REAL HOJE: bids+${hojeBids} proposals+${hojeProp} ai+${hojeAi}`);
await prisma.$disconnect();

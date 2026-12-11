const { prisma } = await import("../lib/db.ts");
const [primeiro, ultimo, porMes] = await Promise.all([
  prisma.funnelEvent.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true, event: true } }),
  prisma.funnelEvent.findFirst({ orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
  prisma.$queryRaw`SELECT date_trunc('month', "createdAt") m, COUNT(*)::int n FROM "FunnelEvent" GROUP BY m ORDER BY m`,
]);
console.log("primeiro evento:", primeiro?.createdAt.toISOString().slice(0,10), primeiro?.event);
console.log("último:", ultimo?.createdAt.toISOString().slice(0,16));
for (const m of porMes) console.log(`  ${m.m.toISOString().slice(0,7)}: ${m.n} eventos`);
await prisma.$disconnect();

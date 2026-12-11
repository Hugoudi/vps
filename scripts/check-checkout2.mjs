const { prisma } = await import("../lib/db.ts");
const desde = new Date("2026-09-01");
const nomes = await prisma.funnelEvent.groupBy({
  by: ["event"],
  where: { createdAt: { gte: desde } },
  _count: true,
  orderBy: { _count: { event: "desc" } },
});
console.log("TODOS os eventos desde 01/09:");
for (const n of nomes) console.log(`  ${String(n._count).padStart(5)} ${n.event}`);
await prisma.$disconnect();

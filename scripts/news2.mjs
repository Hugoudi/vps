const { prisma } = await import("../lib/db.ts");
const evs = await prisma.funnelEvent.findMany({
  where: { createdAt: { gte: new Date(Date.now() - 24 * 3600e3) } },
  orderBy: { createdAt: "desc" },
  take: 40,
});
const campos = evs[0] ? Object.keys(evs[0]) : [];
console.log("campos:", campos.join(","));
for (const e of evs.slice(0, 40))
  console.log(`${e.createdAt.toISOString().slice(5,16)} | ${(e.event ?? e.name ?? e.type ?? "?").padEnd(24)} ${(e.email ?? e.organizationId ?? "").slice(0,45)}`);
await prisma.$disconnect();

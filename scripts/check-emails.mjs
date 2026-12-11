const { prisma } = await import("../lib/db.ts");
const journeys = await prisma.whatsJourney.findMany({
  include: { organization: { include: { user: { take: 1 } } } },
});
for (const j of journeys) {
  const u = j.organization.user[0];
  const evs = await prisma.funnelEvent.findMany({
    where: {
      OR: [{ organizationId: j.organizationId }, { email: u?.email ?? "@@" }],
      event: { startsWith: "email:" },
    },
    orderBy: { createdAt: "asc" },
    select: { event: true, createdAt: true, data: true },
  });
  const resumo = {};
  for (const e of evs) resumo[e.event] = (resumo[e.event] ?? 0) + 1;
  const clicks = evs.filter((e) => e.event === "email:clicked");
  console.log("═".repeat(60));
  console.log(`${j.organization.name.slice(0,45)} | ${u?.email}`);
  console.log("  resumo:", JSON.stringify(resumo));
  for (const c of clicks.slice(-5))
    console.log(`  clique ${c.createdAt.toISOString().slice(5,16)} ${JSON.stringify(c.data ?? {}).slice(0,110)}`);
}
// e o quadro geral: quem clicou email nos últimos 30 dias?
const geral = await prisma.funnelEvent.groupBy({
  by: ["email"],
  where: { event: "email:clicked", createdAt: { gte: new Date(Date.now() - 30*864e5) } },
  _count: true,
  orderBy: { _count: { email: "desc" } },
  take: 12,
});
console.log("═".repeat(60));
console.log("TOP CLICADORES (30d):");
for (const g of geral) console.log(`  ${g._count}x ${g.email}`);
await prisma.$disconnect();

const { prisma } = await import("../lib/db.ts");
const journeys = await prisma.whatsJourney.findMany({
  include: { organization: { include: { user: { take: 1 } } } },
});
for (const j of journeys) {
  const u = j.organization.user[0];
  const evs = await prisma.funnelEvent.findMany({
    where: {
      OR: [{ organizationId: j.organizationId }, { email: u?.email ?? "@@" }],
      event: { contains: "password" },
    },
    orderBy: { createdAt: "asc" },
    select: { event: true, createdAt: true },
  });
  const magics = await prisma.funnelEvent.count({
    where: {
      OR: [{ organizationId: j.organizationId }, { email: u?.email ?? "@@" }],
      event: { contains: "magic" },
    },
  });
  console.log(j.organization.name.slice(0,44).padEnd(45),
    "senha:", u?.password ? "DEFINIDA" : "SEM SENHA",
    "| eventos:", JSON.stringify(evs.map(e => e.event + "@" + e.createdAt.toISOString().slice(5,10))),
    "| magic:", magics);
}
await prisma.$disconnect();

const { prisma } = await import("../lib/db.ts");
const flavio = await prisma.organization.findFirst({ where: { name: { contains: "FLAVIO", mode: "insensitive" } } });
const r = await prisma.whatsJourney.updateMany({
  where: { organizationId: flavio.id, status: "active" },
  data: { status: "attendant", repliedAt: new Date() },
});
console.log(`Flavio: jornada → attendant (${r.count} atualizada)`);
const status = await prisma.whatsJourney.findMany({ include: { organization: { select: { name: true } } } });
for (const j of status) console.log(`  ${j.organization.name.slice(0,42).padEnd(43)} ${j.status}`);
await prisma.$disconnect();

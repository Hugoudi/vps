const { prisma } = await import("../lib/db.ts");
const ms = await prisma.whatsJourneyMessage.findMany({
  where: { step: 1 },
  include: { journey: { include: { organization: { select: { name: true } } } } },
  orderBy: { sentAt: "asc" },
});
for (const m of ms) {
  console.log(`\n══ ${m.journey.organization.name} [${m.sentAt?.toISOString()}]`);
  console.log(m.text);
}
await prisma.$disconnect();

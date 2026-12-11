const { evaluateJourneySteps } = await import("../lib/wa-journey.ts");
const { prisma } = await import("../lib/db.ts");
const { normalizeWaNumber } = await import("../lib/whatsapp-notify.ts");
const journeys = await prisma.whatsJourney.findMany({
  include: { organization: { include: { user: { take: 1 } } } },
});
for (const j of journeys) {
  const f = await evaluateJourneySteps(j.organizationId);
  const n = normalizeWaNumber(j.organization.user[0]?.whatsappNumber);
  console.log(j.organization.name.slice(0,42).padEnd(43), JSON.stringify(f), "| zap:", n ?? "INVALIDO-fixo");
}
await prisma.$disconnect();

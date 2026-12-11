const { prisma } = await import("../lib/db.ts");
const journeys = await prisma.whatsJourney.findMany({
  include: { organization: { include: { company: true } } },
});
for (const j of journeys) {
  const c = j.organization.company;
  console.log(`${j.organization.name.slice(0,44).padEnd(45)} cnae=${c?.cnae ?? "-"} | ${c?.cnaeDescricao ?? "-"}`);
}
await prisma.$disconnect();

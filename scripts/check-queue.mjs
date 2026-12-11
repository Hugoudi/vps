const { prisma } = await import("../lib/db.ts");
const js = await prisma.whatsJourney.findMany({
  include: { organization: { select: { name: true } }, messages: { orderBy: { step: "asc" } } },
});
for (const j of js) {
  console.log(`\n${j.organization.name.slice(0,42).padEnd(43)} status=${j.status} lastStep=${j.lastStepSent}`);
  for (const m of j.messages)
    console.log(`  step ${m.step} | sentAt=${m.sentAt?.toISOString() ?? "PENDENTE"} | ${m.text.slice(0, 60)}`);
}
await prisma.$disconnect();

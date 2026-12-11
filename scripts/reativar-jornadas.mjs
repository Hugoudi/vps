const { prisma } = await import("../lib/db.ts");
for (const nome of ["MIRIAM", "FLAVIO"]) {
  const org = await prisma.organization.findFirst({ where: { name: { contains: nome, mode: "insensitive" } } });
  const r = await prisma.whatsJourney.updateMany({
    where: { organizationId: org.id, status: "attendant" },
    data: { status: "active" },
  });
  console.log(`${org.name}: attendant → active (${r.count})`);
}
const status = await prisma.whatsJourney.findMany({ include: { organization: { select: { name: true, trialEndsAt: true } } } });
console.log("\nJORNADAS:");
for (const j of status)
  console.log(`  ${j.organization.name.slice(0,42).padEnd(43)} ${j.status.padEnd(10)} lastStep=${j.lastStepSent} trial→${j.organization.trialEndsAt?.toISOString().slice(0,10)}`);
await prisma.$disconnect();

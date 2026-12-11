const { prisma } = await import("../lib/db.ts");
const us = await prisma.user.findMany({
  where: { whatsappNumber: { contains: "34991981085" } },
  include: { organization: { include: { whatsJourney: { include: { messages: { where: { sentAt: null } } } } } } },
});
for (const u of us)
  console.log(`${u.email} | wa=${u.whatsappNumber} | org=${u.organization?.name} | jornada=${u.organization?.whatsJourney?.status} | pendentes=${u.organization?.whatsJourney?.messages.length}`);
await prisma.$disconnect();

const { prisma } = await import("../lib/db.ts");
const msgs = await prisma.whatsJourneyMessage.findMany({
  orderBy: { createdAt: "desc" },
  include: { journey: { include: { organization: { select: { name: true } } } } },
});
for (const m of msgs)
  console.log(`  ${m.journey.organization.name.slice(0,42).padEnd(43)} passo=${m.step} kind=${m.kind.padEnd(6)} criada=${m.createdAt.toISOString().slice(5,16)} enviada=${m.sentAt?.toISOString().slice(5,16) ?? "PENDENTE"}`);
console.log(`\ntotal: ${msgs.length} | enviadas: ${msgs.filter(m=>m.sentAt).length} | pendentes: ${msgs.filter(m=>!m.sentAt).length}`);
await prisma.$disconnect();

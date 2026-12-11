const { prisma } = await import("../lib/db.ts");
const ontem = new Date(Date.now() - 24 * 3600e3);

const jornadas = await prisma.whatsJourney.findMany({
  include: { organization: { select: { name: true } } },
});
console.log("══ JORNADAS");
for (const j of jornadas)
  console.log(`  ${j.organization.name.slice(0,40).padEnd(42)} ${j.status.padEnd(10)} replied=${j.repliedAt?.toISOString() ?? "-"}`);

console.log("\n══ EVENTOS 24h (orgs da jornada + novos signups)");
const evs = await prisma.funnelEvent.findMany({
  where: { createdAt: { gte: ontem } },
  orderBy: { createdAt: "desc" },
  take: 80,
  include: { organization: { select: { name: true } } },
});
for (const e of evs)
  console.log(`  ${e.createdAt.toISOString().slice(5,16)} | ${(e.organization?.name ?? e.email ?? "?").slice(0,32).padEnd(33)} ${e.type}${e.path ? " " + e.path.slice(0,40) : ""}`);

const novos = await prisma.organization.findMany({
  where: { createdAt: { gte: ontem } },
  select: { name: true, createdAt: true },
});
console.log("\n══ SIGNUPS 24h:", novos.length);
for (const o of novos) console.log(`  ${o.createdAt.toISOString().slice(5,16)} ${o.name}`);

const magic = await prisma.signupToken.findMany({
  where: { usedAt: { gte: ontem }, data: { path: ["kind"], equals: "magic" } },
  select: { usedAt: true, data: true },
});
console.log("\n══ MAGIC LINKS USADOS 24h:", magic.length);
for (const m of magic) console.log(`  ${m.usedAt.toISOString().slice(5,16)} ${m.data?.email}`);
await prisma.$disconnect();

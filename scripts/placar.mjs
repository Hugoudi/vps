const { prisma } = await import("../lib/db.ts");
const hoje = new Date(); hoje.setHours(0,0,0,0);

const evs = await prisma.funnelEvent.findMany({
  where: { createdAt: { gte: hoje } },
  orderBy: { createdAt: "desc" },
});
const porEmail = {};
for (const e of evs) {
  const k = e.email ?? e.organizationId ?? "?";
  (porEmail[k] = porEmail[k] ?? []).push(`${e.event}@${e.createdAt.toISOString().slice(11,16)}`);
}
console.log(`══ EVENTOS HOJE (${evs.length} total, ${Object.keys(porEmail).length} atores)`);
for (const [k, list] of Object.entries(porEmail).sort((a,b)=>b[1].length-a[1].length)) {
  const tipos = {};
  list.forEach(t => { const ev = t.split("@")[0]; tipos[ev] = (tipos[ev]??0)+1; });
  console.log(`  ${k.slice(0,44).padEnd(45)} ${Object.entries(tipos).map(([e,c])=>`${e}×${c}`).join(" ")}`);
}

const js = await prisma.whatsJourney.findMany({ include: { organization: { select: { name: true } } } });
console.log("\n══ JORNADAS");
for (const j of js) console.log(`  ${j.organization.name.slice(0,40).padEnd(42)} ${j.status} replied=${j.repliedAt?.toISOString().slice(5,16) ?? "-"}`);

const gf = await prisma.organization.findUnique({ where: { id: "cmv1a6tmk0000l506gnc4fkf1" }, select: { status: true, trialEndsAt: true } });
console.log(`\n══ gf: status=${gf.status} trialEnds=${gf.trialEndsAt?.toISOString().slice(0,10)}`);
const magicUsados = await prisma.signupToken.findMany({ where: { usedAt: { gte: hoje }, data: { path: ["kind"], equals: "magic" } }, select: { usedAt: true, data: true } });
console.log(`══ MAGIC LINKS USADOS HOJE: ${magicUsados.length}`);
for (const m of magicUsados) console.log(`  ${m.usedAt.toISOString().slice(11,16)} ${m.data?.email}`);
await prisma.$disconnect();

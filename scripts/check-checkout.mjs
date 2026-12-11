const { prisma } = await import("../lib/db.ts");
const evs = await prisma.funnelEvent.findMany({
  where: { event: { in: ["checkout:viewed", "checkout:started", "checkout:completed", "payment:submitted", "payment:approved"] } },
  orderBy: { createdAt: "desc" },
  select: { organizationId: true, email: true, event: true, createdAt: true, data: true },
});
const porAlvo = {};
for (const e of evs) {
  const k = e.organizationId ?? e.email ?? "?";
  porAlvo[k] ??= { orgId: e.organizationId, email: e.email, eventos: [], ult: e.createdAt };
  porAlvo[k].eventos.push(e.event + "@" + e.createdAt.toISOString().slice(5, 16));
  porAlvo[k].email ??= e.email;
}
const orgIds = [...new Set(evs.map(e => e.organizationId).filter(Boolean))];
const orgs = await prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true, status: true } });
const mapa = Object.fromEntries(orgs.map(o => [o.id, o]));
for (const [k, d] of Object.entries(porAlvo)) {
  const org = d.orgId ? mapa[d.orgId] : null;
  const resumo = {};
  for (const e of evs.filter(x => (x.organizationId ?? x.email) === k)) resumo[e.event] = (resumo[e.event] ?? 0) + 1;
  console.log(`${(org?.name ?? d.email ?? k).slice(0,44).padEnd(45)} [${(org?.status ?? "?").padEnd(9)}]`, JSON.stringify(resumo), "| últ:", d.ult.toISOString().slice(5, 16));
}
await prisma.$disconnect();

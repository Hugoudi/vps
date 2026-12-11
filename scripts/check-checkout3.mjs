const { prisma } = await import("../lib/db.ts");
const evs = await prisma.funnelEvent.findMany({
  where: {
    createdAt: { gte: new Date("2026-09-01") },
    event: { in: ["checkout:viewed","checkout:started","checkout:clicked","checkout:completed","payment:pending","payment:submitted","payment:approved","paywall:viewed","landing:pricing_viewed"] },
  },
  orderBy: { createdAt: "desc" },
  select: { organizationId: true, email: true, event: true, createdAt: true },
});
const porAlvo = new Map();
for (const e of evs) {
  const k = e.organizationId ?? e.email ?? "sem-id";
  if (!porAlvo.has(k)) porAlvo.set(k, { email: e.email, resumo: {}, ult: e.createdAt });
  const d = porAlvo.get(k);
  d.resumo[e.event] = (d.resumo[e.event] ?? 0) + 1;
  d.email ??= e.email;
}
const orgIds = [...new Set(evs.map(e => e.organizationId).filter(Boolean))];
const orgs = await prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true, status: true } });
const mapa = Object.fromEntries(orgs.map(o => [o.id, o]));
for (const [k, d] of [...porAlvo.entries()].sort((a,b) => b[1].ult - a[1].ult)) {
  const org = mapa[k];
  console.log(`${(org?.name ?? d.email ?? k).slice(0,44).padEnd(45)} [${(org?.status ?? "?").padEnd(9)}] ${JSON.stringify(d.resumo)} últ:${d.ult.toISOString().slice(5,16)}`);
}
await prisma.$disconnect();

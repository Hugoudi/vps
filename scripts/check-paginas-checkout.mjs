const { prisma } = await import("../lib/db.ts");
const evs = await prisma.funnelEvent.findMany({
  where: { event: "app:page_view", createdAt: { gte: new Date("2026-09-01") } },
  orderBy: { createdAt: "desc" },
  select: { email: true, organizationId: true, createdAt: true, data: true },
});
const ck = evs.filter(e => /checkout|paywall|planos/i.test(JSON.stringify(e.data ?? "")));
const orgIds = [...new Set(ck.map(e => e.organizationId).filter(Boolean))];
const orgs = await prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true, status: true } });
const mapa = Object.fromEntries(orgs.map(o => [o.id, o]));
const porAlvo = new Map();
for (const e of ck) {
  const nome = mapa[e.organizationId]?.name ?? e.email ?? "sem-id";
  if (!porAlvo.has(nome)) porAlvo.set(nome, { status: mapa[e.organizationId]?.status ?? "?", hits: [] });
  porAlvo.get(nome).hits.push(JSON.stringify(e.data ?? {}).match(/"path":"([^"]+)"/)?.[1] ?? "?", e.createdAt);
}
for (const [nome, d] of porAlvo) {
  const datas = d.hits.filter((_, i) => i % 2).map(d2 => d2.toISOString().slice(5, 16));
  const paths = [...new Set(d.hits.filter((_, i) => !(i % 2)))];
  console.log(`${nome.slice(0,44).padEnd(45)} [${d.status.padEnd(9)}] ${d.hits.length/2}x ${paths.join(", ")} | ${datas.join(" ")}`);
}
await prisma.$disconnect();

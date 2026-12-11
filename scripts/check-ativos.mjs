const { prisma } = await import("../lib/db.ts");
const desde = new Date(Date.now() - 14 * 864e5);
const evs = await prisma.funnelEvent.findMany({
  where: {
    createdAt: { gte: desde },
    event: { in: ["app:bid_view", "app:page_view", "app:feature_used", "checkout:viewed", "checkout:started"] },
    organizationId: { not: null },
  },
  select: { organizationId: true, event: true, createdAt: true },
});
const porOrg = {};
for (const e of evs) {
  const o = e.organizationId;
  porOrg[o] ??= { views: 0, bids: 0, checkout: 0, ult: e.createdAt };
  if (e.event === "app:bid_view") porOrg[o].bids++;
  else if (e.event.startsWith("checkout")) porOrg[o].checkout++;
  else porOrg[o].views++;
  if (e.createdAt > porOrg[o].ult) porOrg[o].ult = e.createdAt;
}
const orgs = await prisma.organization.findMany({
  where: { id: { in: Object.keys(porOrg) } },
  select: { id: true, name: true, status: true },
});
const mapa = Object.fromEntries(orgs.map((o) => [o.id, o]));
const linhas = Object.entries(porOrg)
  .map(([id, d]) => ({ org: mapa[id], ...d }))
  .sort((a, b) => b.ult - a.ult);
console.log("ATIVIDADE NO APP — últimos 14 dias:\n");
for (const l of linhas)
  console.log(
    `  ${(l.org?.name ?? "?").slice(0,42).padEnd(43)} [${(l.org?.status ?? "?").padEnd(9)}] ` +
    `últ:${l.ult.toISOString().slice(5,16)} views:${l.views} bids:${l.bids} checkout:${l.checkout}`
  );
await prisma.$disconnect();

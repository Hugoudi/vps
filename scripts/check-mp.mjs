const { prisma } = await import("../lib/db.ts");
const logs = await prisma.mercadoPagoWebhookLog.findMany({
  orderBy: { receivedAt: "desc" },
  take: 40,
  select: { receivedAt: true, eventType: true, status: true, orgId: true, paymentId: true, payload: true },
});
console.log("WEBHOOKS MERCADO PAGO (" + logs.length + "):");
const orgIds = [...new Set(logs.map(l => l.orgId).filter(Boolean))];
const orgs = await prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } });
const mapa = Object.fromEntries(orgs.map(o => [o.id, o.name]));
for (const l of logs) {
  const ext = l.payload?.data?.external_reference ?? l.payload?.external_reference ?? "";
  console.log(`  ${l.receivedAt.toISOString().slice(5,16)} ${l.eventType} status=${l.status} org=${mapa[l.orgId] ?? l.orgId ?? "-"} pay=${l.paymentId ?? "-"} ref=${String(ext).slice(0,40)}`);
}
// orgs dos 3 checkout_recovery
const recIds = ["cmuzsdrd30000jv06l4rru7f8","cmvif13vj0000le080fmtd4c3","cmtw0baoj0005ia04ehs6pn2t"];
const recs = await prisma.organization.findMany({ where: { id: { in: recIds } }, select: { id: true, name: true, status: true } });
console.log("\ncheckout_recovery enviados para:");
for (const r of recs) console.log(`  ${r.name} [${r.status}]`);
await prisma.$disconnect();

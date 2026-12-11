const { prisma } = await import("../lib/db.ts");
// 1) cliques em email que levavam a /checkout
const clicks = await prisma.funnelEvent.findMany({
  where: { event: "email:clicked", createdAt: { gte: new Date("2026-09-01") } },
  select: { email: true, organizationId: true, createdAt: true, data: true },
});
const paraCheckout = clicks.filter(c => /checkout|plano|assinar/i.test(JSON.stringify(c.data ?? "")));
console.log("CLIQUES EM EMAIL → checkout/plano:");
for (const c of paraCheckout)
  console.log(`  ${c.createdAt.toISOString().slice(5,16)} ${(c.email ?? "?").padEnd(42)} ${JSON.stringify(c.data ?? {}).slice(0,100)}`);
// 2) pra quem o checkout_recovery foi enviado
const rec = await prisma.funnelEvent.findMany({
  where: { event: "checkout_recovery:sent" },
  select: { email: true, organizationId: true, createdAt: true },
});
console.log("\ncheckout_recovery:sent →");
for (const r of rec) console.log(`  ${r.createdAt.toISOString().slice(5,16)} ${r.email} org=${r.organizationId}`);
// 3) qualquer evento cujo data mencione checkout
const outros = await prisma.funnelEvent.findMany({
  where: {
    createdAt: { gte: new Date("2026-09-01") },
    NOT: { event: { in: ["checkout:viewed","checkout:started","checkout:clicked","checkout:completed","payment:pending","payment:submitted","payment:approved","paywall:viewed","landing:pricing_viewed","email:clicked","checkout_recovery:sent"] } },
  },
  select: { email: true, organizationId: true, event: true, createdAt: true, data: true },
});
const comCheckout = outros.filter(c => /checkout|mercado/i.test(JSON.stringify(c.data ?? "")));
console.log("\nOUTROS eventos mencionando checkout/mp:");
for (const c of comCheckout) console.log(`  ${c.createdAt.toISOString().slice(5,16)} ${c.event} ${c.email} ${JSON.stringify(c.data ?? {}).slice(0,90)}`);
await prisma.$disconnect();

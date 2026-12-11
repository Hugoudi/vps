const { prisma } = await import("../lib/db.ts");
const { enrichCnpj } = await import("../lib/enrich-cnpj.ts");
const journeys = await prisma.whatsJourney.findMany({ include: { organization: true } });
const signups = await prisma.funnelEvent.findMany({
  where: { event: "signup:complete", organizationId: { in: journeys.map(j => j.organizationId) } },
  select: { organizationId: true, data: true },
});
const cnpjs = {};
for (const s of signups) { const c = s.data?.cnpj; if (c) cnpjs[s.organizationId] = String(c).replace(/\D/g,""); }
for (const j of journeys) {
  const o = j.organization;
  const cnpj = cnpjs[o.id] ?? o.name.match(/(\d{2})\.?(\d{3})\.?(\d{3})\/?(\d{4})-?(\d{2})/)?.[0]?.replace(/\D/g,"");
  if (!cnpj) { console.log(`${o.name.slice(0,44).padEnd(45)} SEM CNPJ`); continue; }
  try {
    const r = await enrichCnpj(cnpj);
    console.log(`${o.name.slice(0,40).padEnd(41)} ${cnpj}\n    CNAE ${r?.cnae ?? "?"}: ${r?.cnaeDescricao ?? "?"} | razão: ${r?.razaoSocial?.slice(0,50) ?? "-"}`);
  } catch (e) { console.log(`${o.name.slice(0,44).padEnd(45)} ERRO ${e.message.slice(0,60)}`); }
}
await prisma.$disconnect();

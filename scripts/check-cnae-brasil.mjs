const { prisma } = await import("../lib/db.ts");
const journeys = await prisma.whatsJourney.findMany({ include: { organization: true } });
const signups = await prisma.funnelEvent.findMany({
  where: { event: "signup:complete", organizationId: { in: journeys.map(j => j.organizationId) } },
  select: { organizationId: true, data: true },
});
const cnpjs = {};
for (const s of signups) cnpjs[s.organizationId] = s.data?.cnpj ?? null;
for (const j of journeys) {
  const o = j.organization;
  let cnpj = cnpjs[o.id] ?? (o.name.match(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}/)?.[0]?.replace(/\D/g,"") ?? null);
  cnpj = cnpj?.replace(/\D/g, "");
  if (!cnpj) { console.log(`${o.name.slice(0,44).padEnd(45)} sem CNPJ`); continue; }
  try {
    const r = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, { signal: AbortSignal.timeout(10000) });
    const d = await r.json();
    console.log(`${o.name.slice(0,38).padEnd(39)} cnae=${d.cnae_fiscal} ${d.cnae_fiscal_descricao ?? ""}`);
    for (const s of (d.cnaes_secundarios ?? []).slice(0, 4)) console.log(`    sec: ${s.codigo} ${s.descricao}`);
  } catch (e) { console.log(`${o.name.slice(0,44).padEnd(45)} ERRO ${e.message}`); }
}
await prisma.$disconnect();

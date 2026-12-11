const { prisma } = await import("../lib/db.ts");
const { buildStepMessage } = await import("../lib/wa-journey.ts");

const journeys = await prisma.whatsJourney.findMany({
  where: { status: "active" },
  include: {
    organization: { include: { pncpKeyword: { where: { isActive: true } }, user: { orderBy: { createdAt: "asc" }, take: 1 } } },
    messages: { where: { sentAt: null } },
  },
});
const agora = new Date();
for (const j of journeys) {
  const o = j.organization;
  if (/flavio/i.test(o.name)) continue;
  const kws = o.pncpKeyword.map(k => k.keyword.toLowerCase());
  const notifs = await prisma.pncpNotification.findMany({
    where: { organizationId: o.id, OR: [{ dataEncerramentoProposta: { gte: agora } }, { dataEncerramentoProposta: null }] },
    orderBy: { dataEncerramentoProposta: "asc" },
    take: 200,
  });
  const match = notifs.filter(n => kws.some(k => (n.objeto ?? "").toLowerCase().includes(k)));
  const ed = match[0] ?? notifs[0];
  if (!ed) { console.log(`${o.name.slice(0,40)}: sem notif aberta`); continue; }
  const anchor = {
    pncpId: ed.pncpId, orgao: ed.orgaoNome ?? "órgão", objeto: (ed.objeto ?? "").slice(0, 90),
    prazo: ed.dataEncerramentoProposta?.toISOString() ?? null, portal: "PNCP",
    link: ed.pncpUrl ?? ed.urlEdital ?? null, valor: ed.valorEstimado ?? null,
  };
  const u = o.user[0];
  const text = buildStepMessage(1, "step", { nome: u?.name ?? o.name, ed: anchor, trialEndsAt: o.trialEndsAt, faixa: null });
  const pend = j.messages.find(m => m.step === 1);
  await prisma.$transaction([
    prisma.whatsJourney.update({ where: { id: j.id }, data: { edital: JSON.stringify(anchor) } }),
    ...(pend ? [prisma.whatsJourneyMessage.update({ where: { id: pend.id }, data: { text } })] : []),
  ]);
  console.log(`\n=== ${o.name} → âncora: ${anchor.orgao} prazo=${anchor.prazo?.slice(0,10)} (casou keyword: ${match.length ? "SIM" : "fallback"})`);
  console.log(text);
}
await prisma.$disconnect();

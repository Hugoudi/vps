const { prisma } = await import("../lib/db.ts");
const { pickEditalAnchor, buildStepMessage, evaluateJourneySteps, waLink } = await import("../lib/wa-journey.ts");
const { normalizeWaNumber } = await import("../lib/whatsapp-notify.ts");

const journeys = await prisma.whatsJourney.findMany({
  where: { status: "active" },
  include: { organization: { include: { user: { orderBy: { createdAt: "asc" }, take: 1 } } } },
});

for (const j of journeys) {
  const org = j.organization;
  if (/flavio/i.test(org.name)) { console.log(`— ${org.name}: pulando (já atendido)`); continue; }
  const u = org.user[0];
  const flags = await evaluateJourneySteps(org.id);
  const passo = flags.view || flags.ai ? (flags.proposal ? (flags.docs ? 4 : 3) : 2) : 1;
  let edital = j.edital ? JSON.parse(j.edital) : null;
  const prazoPassou = edital?.prazo && new Date(edital.prazo).getTime() < Date.now() - 864e5;
  if (!edital || prazoPassou) edital = await pickEditalAnchor(org.id);
  if (edital) await prisma.whatsJourney.update({ where: { id: j.id }, data: { edital: JSON.stringify(edital) } });
  const text = buildStepMessage(passo, "step", { nome: u?.name ?? org.name, ed: edital, trialEndsAt: org.trialEndsAt, faixa: null });
  await prisma.$transaction([
    prisma.whatsJourneyMessage.create({ data: { journeyId: j.id, step: passo, kind: "step", text, waLink: waLink(u?.whatsappNumber, text) } }),
    prisma.whatsJourney.update({ where: { id: j.id }, data: { lastStepSent: passo, lastMsgAt: new Date(), stepsDone: JSON.stringify(flags) } }),
  ]);
  const zap = normalizeWaNumber(u?.whatsappNumber);
  console.log(`\n=== ${org.name} → passo ${passo} | zap=${zap ?? "INVÁLIDO"} | âncora=${edital?.orgao ?? "nenhuma"}`);
  console.log(text);
}
await prisma.$disconnect();

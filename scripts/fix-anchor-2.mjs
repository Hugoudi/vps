const { prisma } = await import("../lib/db.ts");
const { buildStepMessage } = await import("../lib/wa-journey.ts");

const ESCOLHAS = [
  { nome: "MIRIAM", objeto: "MATERIAL ELÉTRICO - SEGUNDO TERMO DE REFERENCIA" },
  { nome: "CIDADE", objeto: "SERVIÇOS DE PUBLICIDADE PRESTADOS POR INTERMÉDIO" },
];
for (const e of ESCOLHAS) {
  const org = await prisma.organization.findFirst({ where: { name: { contains: e.nome, mode: "insensitive" } }, include: { user: { orderBy: { createdAt: "asc" }, take: 1 } } });
  const ed = await prisma.pncpNotification.findFirst({
    where: { organizationId: org.id, objeto: { contains: e.objeto } },
    orderBy: { dataEncerramentoProposta: "asc" },
  });
  const anchor = {
    pncpId: ed.pncpId, orgao: ed.orgaoNome ?? "órgão", objeto: (ed.objeto ?? "").slice(0, 90),
    prazo: ed.dataEncerramentoProposta?.toISOString() ?? null, portal: "PNCP",
    link: ed.pncpUrl ?? ed.urlEdital ?? null, valor: ed.valorEstimado ?? null,
  };
  const j = await prisma.whatsJourney.findFirst({ where: { organizationId: org.id }, include: { messages: { where: { sentAt: null, step: 1 } } } });
  const text = buildStepMessage(1, "step", { nome: org.user[0]?.name ?? org.name, ed: anchor, trialEndsAt: org.trialEndsAt, faixa: null });
  await prisma.$transaction([
    prisma.whatsJourney.update({ where: { id: j.id }, data: { edital: JSON.stringify(anchor) } }),
    ...(j.messages.length ? [prisma.whatsJourneyMessage.update({ where: { id: j.messages[0].id }, data: { text } })] : []),
  ]);
  console.log(`\n=== ${org.name} → ${anchor.orgao} prazo=${anchor.prazo?.slice(0,10)}`);
  console.log(text);
}
await prisma.$disconnect();

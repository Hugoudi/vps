const { prisma } = await import("../lib/db.ts");
const { buildStepMessage } = await import("../lib/wa-journey.ts");
const { createMagicSession } = await import("../lib/magic-link.ts");

const NOMES = ["MIRIAM", "GLL", "CIDADE", "M&M", "K. M."];
for (const nome of NOMES) {
  const org = await prisma.organization.findFirst({
    where: { name: { contains: nome, mode: "insensitive" } },
    include: { user: { orderBy: { createdAt: "asc" }, take: 1 } },
  });
  const j = await prisma.whatsJourney.findFirst({ where: { organizationId: org.id } });
  const ed = j.edital ? JSON.parse(j.edital) : null;
  if (!ed) { console.log(`${org.name}: sem âncora — pulando`); continue; }
  const u = org.user[0];
  const build = u?.email ? await createMagicSession(u.email) : null;
  const link = build ? build("/pncp") : "https://www.liciteagora.com.br/pncp";
  const text = `${buildStepMessage(1, "step", { nome: u?.name ?? org.name, ed, trialEndsAt: org.trialEndsAt, faixa: null })}\n\nVer edital no LiciteAgora: ${link}`;
  await prisma.whatsJourneyMessage.create({ data: { journeyId: j.id, step: 1, text } });
  console.log(`\n══ ${org.name}:`);
  console.log(text);
}
await prisma.$disconnect();

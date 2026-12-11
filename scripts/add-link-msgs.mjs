const { prisma } = await import("../lib/db.ts");
const { createMagicSession } = await import("../lib/magic-link.ts");

const journeys = await prisma.whatsJourney.findMany({
  where: { status: "active" },
  include: { organization: { include: { user: { orderBy: { createdAt: "asc" }, take: 1 } } }, messages: { where: { sentAt: null } } },
});
for (const j of journeys) {
  const o = j.organization;
  const u = o.user[0];
  if (!u?.email) { console.log(`${o.name}: sem email — pulando`); continue; }
  if (/flavio/i.test(o.name)) continue;
  if (/arrf/i.test(o.name)) {
    // segura: âncora fora do nicho farmacêutico — remove pendente, cron regera
    const del = await prisma.whatsJourneyMessage.deleteMany({ where: { journeyId: j.id, sentAt: null } });
    console.log(`arrf: ${del.count} msg(ns) pendente(s) removida(s) — aguarda âncora do nicho`);
    continue;
  }
  const build = await createMagicSession(u.email);
  const link = build ? build("/pncp") : "https://www.liciteagora.com.br/pncp";
  for (const m of j.messages) {
    const text = `${m.text}\n\nVer edital no LiciteAgora: ${link}`;
    await prisma.whatsJourneyMessage.update({ where: { id: m.id }, data: { text } });
    console.log(`\n=== ${o.name} (passo ${m.step}):`);
    console.log(text);
  }
}
await prisma.$disconnect();

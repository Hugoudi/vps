/** Auditoria profunda dos usuários da jornada WhatsApp. */
import { prisma } from "../lib/db";
import { evaluateJourneySteps } from "../lib/wa-journey";

async function main() {
  const journeys = await prisma.whatsJourney.findMany({
    include: {
      organization: {
        include: { user: { orderBy: { createdAt: "asc" }, take: 1 } },
      },
      messages: { orderBy: { createdAt: "asc" } },
    },
  });

  for (const j of journeys) {
    const org = j.organization;
    const u = org.user[0];
    const flags = await evaluateJourneySteps(org.id);

    const [events, bids, certs, ai, notifs] = await Promise.all([
      prisma.funnelEvent.findMany({
        where: { organizationId: org.id },
        orderBy: { createdAt: "asc" },
        select: { event: true, createdAt: true, data: true },
      }),
      prisma.bid.findMany({
        where: { organizationId: org.id },
        include: {
          proposal: { include: { _count: { select: { proposalItem: true } } } },
          _count: { select: { bidItem: true } },
        },
      }),
      prisma.certidao.findMany({ where: { organizationId: org.id } }),
      prisma.aiUsageLog.findMany({
        where: { organizationId: org.id },
        orderBy: { createdAt: "asc" },
        select: { action: true, model: true, createdAt: true },
      }),
      prisma.pncpNotification.count({ where: { organizationId: org.id, isRead: true } }),
    ]);

    console.log("═".repeat(70));
    console.log(`${org.name} | user=${u?.name} zap=${u?.whatsappNumber} org=${org.status} trial→${org.trialEndsAt?.toISOString()?.slice(0, 10)}`);
    console.log(`JORNADA: status=${j.status} lastStep=${j.lastStepSent} flagsDetectadas=${JSON.stringify(flags)}`);
    if (j.edital) {
      const ed = JSON.parse(j.edital);
      console.log(`ÂNCORA: ${ed.orgao} | prazo=${ed.prazo?.slice(0, 10)} | portal=${ed.portal}`);
    }
    for (const m of j.messages)
      console.log(`  msg passo=${m.step} kind=${m.kind} enviada=${m.sentAt?.toISOString() ?? "PENDENTE"}`);

    console.log(`\nATIVIDADE (${events.length} eventos, ${notifs} notif lidas):`);
    for (const e of events.slice(-15)) {
      const d = e.data ? JSON.stringify(e.data).slice(0, 90) : "";
      console.log(`  ${e.createdAt.toISOString().slice(5, 16)} ${e.event} ${d}`);
    }

    console.log(`\nBIDS: ${bids.length}`);
    for (const b of bids)
      for (const p of b.proposal)
        console.log(`  bid "${(b.title ?? b.orgao).slice(0, 50)}" itens=${b._count.bidItem} → proposta status=${p.status} itensPrecificados=${p._count.proposalItem}`);

    console.log(`CERTIDÕES: ${certs.length}`);
    for (const c of certs)
      console.log(`  ${c.tipo} status=${c.status} vence=${c.dataVencimento.toISOString().slice(0, 10)}`);

    console.log(`IA: ${ai.length} usos`);
    for (const a of ai.slice(-5)) console.log(`  ${a.createdAt.toISOString().slice(5, 16)} ${a.action} (${a.model})`);

    // erros: eventos com "error"/"fail" no nome ou data
    const erros = events.filter(
      (e) => /error|fail|erro/i.test(e.event) || /error|erro/i.test(JSON.stringify(e.data ?? "")),
    );
    if (erros.length) {
      console.log(`\n⚠️ ERROS DETECTADOS (${erros.length}):`);
      for (const e of erros) console.log(`  ${e.createdAt.toISOString().slice(5, 16)} ${e.event} ${JSON.stringify(e.data).slice(0, 120)}`);
    }
    console.log();
  }
}

main().finally(() => prisma.$disconnect());

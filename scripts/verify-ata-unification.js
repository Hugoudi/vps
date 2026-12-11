const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

async function main() {
  const proposals = await prisma.proposal.findMany({
    include: {
      items: true,
      atas: {
        include: {
          items: true,
          commitments: {
            include: {
              items: true,
            },
          },
        },
      },
      bid: true,
    },
  });

  const multi = proposals.filter((p) => p.atas.length > 1);
  const results = [];

  for (const p of multi) {
    const proposalItems = p.items || [];
    const proposalBidItemIds = new Set(
      proposalItems.map((pi) => pi.bidItemId).filter(Boolean)
    );

    const atas = p.atas || [];
    const masters = atas.filter((a) => (a.observacao || "").includes("MIGRADA: master"));
    const actives = atas.filter((a) => a.status === "ATIVA");

    let totalCommitments = 0;
    let totalCommitmentItems = 0;
    let totalAtaItems = 0;
    let missingInAnyAta = 0;

    for (const ata of atas) {
      totalCommitments += ata.commitments?.length || 0;
      totalAtaItems += ata.items?.length || 0;
      const commitmentItems = (ata.commitments || []).flatMap((c) => c.items || []);
      totalCommitmentItems += commitmentItems.length;

      const ataBidItemIds = new Set(
        (ata.items || []).map((ai) => ai.bidItemId).filter(Boolean)
      );
      const missing = [...proposalBidItemIds].filter((id) => !ataBidItemIds.has(id));
      if (missing.length) missingInAnyAta += 1;
    }

    results.push({
      proposalId: p.id,
      orgao: p.bid?.orgao || "",
      processo: p.bid?.numeroProcesso || "",
      atas: atas.length,
      atasAtivas: actives.length,
      atasMarcadasMigradas: masters.length,
      ataItemsTotal: totalAtaItems,
      commitmentsTotal: totalCommitments,
      commitmentItemsTotal: totalCommitmentItems,
      atasComItensFaltandoVsProposta: missingInAnyAta,
    });
  }

  console.log(`Propostas com mais de 1 ATA: ${results.length}`);
  if (results.length) {
    console.table(results);
  }

  const stillMulti = results.filter((r) => r.atas > 1).length;
  console.log(`\nResumo:`);
  console.log(`- Propostas ainda com >1 ATA: ${stillMulti}`);
  console.log(`- ATAs marcadas como MIGRADA: ${results.reduce((s, r) => s + r.atasMarcadasMigradas, 0)}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

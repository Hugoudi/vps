const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

const APPLY = process.argv.includes("--apply");

function sum(arr, key) {
  return arr.reduce((acc, item) => acc + (item[key] || 0), 0);
}

function pickMaster(atas) {
  return [...atas].sort((a, b) => {
    const aTime = new Date(a.createdAt).getTime();
    const bTime = new Date(b.createdAt).getTime();
    if (aTime !== bTime) return aTime - bTime;
    return a.id.localeCompare(b.id);
  })[0];
}

function toNumber(value) {
  if (value == null) return 0;
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

async function main() {
  const proposalsWithAtas = await prisma.proposal.findMany({
    where: { atas: { some: {} } },
    include: {
      bid: true,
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
    },
  });

  const rows = proposalsWithAtas.filter((p) => p.atas.length > 1);

  if (rows.length === 0) {
    console.log("Nenhuma proposta com mais de 1 ATA.");
    return;
  }

  console.log(`Propostas com mais de 1 ATA: ${rows.length}`);
  console.log(`Modo: ${APPLY ? "APPLY" : "DRY-RUN"}`);

  const summary = [];

  for (const proposal of rows) {
    const master = pickMaster(proposal.atas);
    const others = proposal.atas.filter((a) => a.id !== master.id);

    const proposalItems = proposal.items || [];
    const proposalItemsByBidId = new Map(
      proposalItems
        .filter((pi) => pi.bidItemId)
        .map((pi) => [pi.bidItemId, pi])
    );

    const masterItemByBidId = new Map(
      (master.items || []).filter((ai) => ai.bidItemId).map((ai) => [ai.bidItemId, ai])
    );

    let createCount = 0;
    let moveCommitments = 0;
    let moveCommitmentItems = 0;
    let migratedAtas = 0;

    const run = async (tx) => {
      for (const pi of proposalItems) {
        if (!pi.bidItemId) continue;
        if (masterItemByBidId.has(pi.bidItemId)) continue;

        if (APPLY) {
          const created = await tx.ataItem.create({
            data: {
              ataId: master.id,
              bidItemId: pi.bidItemId,
              quantidadeContratada: toNumber(pi.quantidadeItem),
              quantidadeEmpenhada: 0,
              quantidadeEntregue: 0,
              valorUnitario: toNumber(pi.valorUnitario || pi.valorUnitMinimo || pi.valorOrcado),
              marca: pi.marca || null,
              modelo: pi.modelo || null,
            },
          });
          masterItemByBidId.set(pi.bidItemId, created);
        }

        createCount += 1;
      }

      for (const ata of others) {
        const oldItemsById = new Map((ata.items || []).map((ai) => [ai.id, ai]));

        for (const oldItem of ata.items || []) {
          if (!oldItem.bidItemId) continue;
          if (masterItemByBidId.has(oldItem.bidItemId)) continue;

          if (APPLY) {
            const created = await tx.ataItem.create({
              data: {
                ataId: master.id,
                bidItemId: oldItem.bidItemId,
                quantidadeContratada: toNumber(oldItem.quantidadeContratada),
                quantidadeEmpenhada: 0,
                quantidadeEntregue: 0,
                valorUnitario: toNumber(oldItem.valorUnitario),
                marca: oldItem.marca || null,
                modelo: oldItem.modelo || null,
              },
            });
            masterItemByBidId.set(oldItem.bidItemId, created);
          }

          createCount += 1;
        }

        for (const commitment of ata.commitments || []) {
          moveCommitments += 1;

          if (APPLY) {
            await tx.commitment.update({
              where: { id: commitment.id },
              data: { ataId: master.id },
            });
          }

          for (const cItem of commitment.items || []) {
            const oldAtaItem = oldItemsById.get(cItem.ataItemId);
            const bidItemId = oldAtaItem?.bidItemId;

            if (!bidItemId) {
              continue;
            }

            let masterItem = masterItemByBidId.get(bidItemId);

            if (!masterItem) {
              if (APPLY) {
                const created = await tx.ataItem.create({
                  data: {
                    ataId: master.id,
                    bidItemId,
                    quantidadeContratada: toNumber(oldAtaItem.quantidadeContratada),
                    quantidadeEmpenhada: 0,
                    quantidadeEntregue: 0,
                    valorUnitario: toNumber(oldAtaItem.valorUnitario),
                    marca: oldAtaItem.marca || null,
                    modelo: oldAtaItem.modelo || null,
                  },
                });
                masterItem = created;
                masterItemByBidId.set(bidItemId, created);
              }
              createCount += 1;
            }

            if (APPLY) {
              await tx.commitmentItem.update({
                where: { id: cItem.id },
                data: { ataItemId: masterItem.id },
              });
            }

            moveCommitmentItems += 1;
          }
        }

        if (APPLY) {
          const note = `MIGRADA: master ${master.id}`;
          await tx.ata.update({
            where: { id: ata.id },
            data: {
              observacao: ata.observacao
                ? `${note} | ${ata.observacao}`
                : note,
            },
          });
        }

        migratedAtas += 1;
      }

      if (APPLY) {
        const masterItems = await tx.ataItem.findMany({
          where: { ataId: master.id },
          include: {
            commitmentItems: {
              include: {
                deliveries: true,
              },
            },
          },
        });

        for (const mItem of masterItems) {
          const totalEmpenhado = sum(mItem.commitmentItems || [], "quantity");
          const totalEntregue = sum(
            (mItem.commitmentItems || []).flatMap((ci) => ci.deliveries || []),
            "quantity"
          );

          await tx.ataItem.update({
            where: { id: mItem.id },
            data: {
              quantidadeEmpenhada: totalEmpenhado,
              quantidadeEntregue: totalEntregue,
            },
          });
        }
      }
    };

    if (APPLY) {
      await prisma.$transaction(run);
    } else {
      await run({
        ataItem: { create: async () => null, findMany: async () => [], update: async () => null },
        commitment: { update: async () => null },
        commitmentItem: { update: async () => null },
        ata: { update: async () => null },
      });
    }

    summary.push({
      proposalId: proposal.id,
      masterAtaId: master.id,
      movedCommitments: moveCommitments,
      movedCommitmentItems: moveCommitmentItems,
      createdAtaItems: createCount,
      migratedAtas,
    });
  }

  console.log("\nResumo:");
  console.table(summary);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

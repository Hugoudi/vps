const fs = require("fs");
const path = require("path");
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

function sum(arr, key) {
  return arr.reduce((acc, item) => acc + (item[key] || 0), 0);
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

  const rows = proposalsWithAtas
    .map((p) => ({
      proposalId: p.id,
      atas: p.atas,
      bid: p.bid,
      items: p.items,
    }))
    .filter((p) => p.atas.length > 1);

  const outDir = path.join(__dirname, "..", "reports");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "ata-unify-checklist.md");
  const outCsvPath = path.join(outDir, "ata-unify-checklist.csv");
  const outItemsCsvPath = path.join(outDir, "ata-unify-checklist-items.csv");
  const outCommitCsvPath = path.join(outDir, "ata-unify-checklist-commitments.csv");

  const lines = [];
  lines.push("# Checklist para Unificar ATAs por Proposta");
  lines.push("");
  lines.push(`Total de propostas com mais de 1 ATA: ${rows.length}`);
  lines.push("");

  const csvRows = [
    [
      "proposalId",
      "orgao",
      "processo",
      "edital",
      "proposalItems",
      "proposalItemsMissingBidItemId",
      "ataId",
      "ataNumero",
      "ataStatus",
      "ataItems",
      "commitments",
      "totalEmpenhadoQuantidade",
      "totalEmpenhadoValor",
      "missingItemsVsProposal",
    ].join(","),
  ];

  const itemCsvRows = [
    [
      "proposalId",
      "orgao",
      "processo",
      "edital",
      "ataId",
      "ataNumero",
      "ataStatus",
      "itemSource",
      "proposalItemId",
      "bidItemId",
      "descricaoItem",
      "quantidadeItem",
      "valorUnitario",
    ].join(","),
  ];

  const commitCsvRows = [
    [
      "proposalId",
      "orgao",
      "processo",
      "edital",
      "ataId",
      "ataNumero",
      "ataStatus",
      "commitmentId",
      "commitmentNumero",
      "commitmentData",
      "commitmentStatus",
      "commitmentObs",
      "commitmentItemId",
      "ataItemId",
      "quantity",
      "valorUnitario",
      "valorTotal",
    ].join(","),
  ];

  rows.forEach((row, idx) => {
    const { proposalId, atas, bid, items } = row;
    const proposalItems = items || [];
    const proposalBidItemIds = new Set(
      proposalItems.map((pi) => pi.bidItemId).filter(Boolean)
    );
    const proposalItemsMissingBid = proposalItems.filter((pi) => !pi.bidItemId);

    lines.push(`## ${idx + 1}) Proposta ${proposalId}`);
    lines.push(`- Orgao: ${bid?.orgao || "N/A"}`);
    lines.push(`- Processo: ${bid?.numeroProcesso || "N/A"}`);
    lines.push(`- Edital: ${bid?.numeroEdital || "N/A"}`);
    lines.push(`- Itens na Proposta: ${proposalItems.length}`);
    lines.push(`- Itens sem bidItemId: ${proposalItemsMissingBid.length}`);
    lines.push("");

    atas.forEach((ata) => {
      const ataItems = ata.items || [];
      const ataBidItemIds = new Set(
        ataItems.map((ai) => ai.bidItemId).filter(Boolean)
      );

      const missingFromAta = [...proposalBidItemIds].filter(
        (id) => !ataBidItemIds.has(id)
      );

      const totalCommitments = ata.commitments?.length || 0;
      const commitmentItems = (ata.commitments || []).flatMap((c) => c.items || []);
      const totalEmpenhado = sum(commitmentItems, "quantity");
      const totalEmpenhadoValor = sum(commitmentItems, "valorTotal");

      lines.push(`### ATA ${ata.numero || "N/A"} (${ata.id})`);
      lines.push(`- Status: ${ata.status}`);
      lines.push(`- Itens na ATA: ${ataItems.length}`);
      lines.push(`- Commitments: ${totalCommitments}`);
      lines.push(`- Total empenhado (quantidade): ${totalEmpenhado}`);
      lines.push(`- Total empenhado (valor): ${totalEmpenhadoValor}`);
      lines.push(`- Itens faltantes vs proposta: ${missingFromAta.length}`);
      lines.push("");

      proposalItemsMissingBid.forEach((pItem) => {
        const itemCsvLine = [
          proposalId,
          bid?.orgao || "",
          bid?.numeroProcesso || "",
          bid?.numeroEdital || "",
          ata.id,
          ata.numero || "",
          ata.status,
          "missing_bidItemId",
          pItem.id,
          "",
          pItem.descricaoItem || pItem.descricao || "",
          pItem.quantidadeItem || "",
          pItem.valorUnitario || pItem.valorUnitMinimo || pItem.valorOrcado || "",
        ]
          .map((value) => {
            const str = String(value ?? "");
            return str.includes(",") || str.includes("\n") || str.includes("\"")
              ? `"${str.replace(/"/g, '""')}"`
              : str;
          })
          .join(",");

        itemCsvRows.push(itemCsvLine);
      });

      missingFromAta.forEach((bidItemId) => {
        const pItem = proposalItems.find((pi) => pi.bidItemId === bidItemId);
        const itemCsvLine = [
          proposalId,
          bid?.orgao || "",
          bid?.numeroProcesso || "",
          bid?.numeroEdital || "",
          ata.id,
          ata.numero || "",
          ata.status,
          "missing_from_ata",
          pItem?.id || "",
          bidItemId,
          pItem?.descricaoItem || pItem?.descricao || "",
          pItem?.quantidadeItem || "",
          pItem?.valorUnitario || pItem?.valorUnitMinimo || pItem?.valorOrcado || "",
        ]
          .map((value) => {
            const str = String(value ?? "");
            return str.includes(",") || str.includes("\n") || str.includes("\"")
              ? `"${str.replace(/"/g, '""')}"`
              : str;
          })
          .join(",");

        itemCsvRows.push(itemCsvLine);
      });

      const commitments = ata.commitments || [];
      commitments.forEach((commitment) => {
        const commitmentItems = commitment.items || [];

        if (commitmentItems.length === 0) {
          const emptyCommitLine = [
            proposalId,
            bid?.orgao || "",
            bid?.numeroProcesso || "",
            bid?.numeroEdital || "",
            ata.id,
            ata.numero || "",
            ata.status,
            commitment.id,
            commitment.numero || "",
            commitment.data ? new Date(commitment.data).toISOString() : "",
            commitment.status || "",
            commitment.obs || "",
            "",
            "",
            "",
            "",
            "",
          ]
            .map((value) => {
              const str = String(value ?? "");
              return str.includes(",") || str.includes("\n") || str.includes("\"")
                ? `"${str.replace(/"/g, '""')}"`
                : str;
            })
            .join(",");

          commitCsvRows.push(emptyCommitLine);
          return;
        }

        commitmentItems.forEach((cItem) => {
          const commitLine = [
            proposalId,
            bid?.orgao || "",
            bid?.numeroProcesso || "",
            bid?.numeroEdital || "",
            ata.id,
            ata.numero || "",
            ata.status,
            commitment.id,
            commitment.numero || "",
            commitment.data ? new Date(commitment.data).toISOString() : "",
            commitment.status || "",
            commitment.obs || "",
            cItem.id,
            cItem.ataItemId,
            cItem.quantity || 0,
            cItem.valorUnitario || 0,
            cItem.valorTotal || 0,
          ]
            .map((value) => {
              const str = String(value ?? "");
              return str.includes(",") || str.includes("\n") || str.includes("\"")
                ? `"${str.replace(/"/g, '""')}"`
                : str;
            })
            .join(",");

          commitCsvRows.push(commitLine);
        });
      });

      const csvLine = [
        proposalId,
        bid?.orgao || "",
        bid?.numeroProcesso || "",
        bid?.numeroEdital || "",
        proposalItems.length,
        proposalItemsMissingBid.length,
        ata.id,
        ata.numero || "",
        ata.status,
        ataItems.length,
        totalCommitments,
        totalEmpenhado,
        totalEmpenhadoValor,
        missingFromAta.length,
      ]
        .map((value) => {
          const str = String(value ?? "");
          return str.includes(",") || str.includes("\n") || str.includes("\"")
            ? `"${str.replace(/"/g, '""')}"`
            : str;
        })
        .join(",");

      csvRows.push(csvLine);
    });

    lines.push("---");
    lines.push("");
  });

  fs.writeFileSync(outPath, lines.join("\n"), "utf8");
  fs.writeFileSync(outCsvPath, csvRows.join("\n"), "utf8");
  fs.writeFileSync(outItemsCsvPath, itemCsvRows.join("\n"), "utf8");
  fs.writeFileSync(outCommitCsvPath, commitCsvRows.join("\n"), "utf8");
  console.log(`Checklist gerado em: ${outPath}`);
  console.log(`CSV gerado em: ${outCsvPath}`);
  console.log(`CSV de itens gerado em: ${outItemsCsvPath}`);
  console.log(`CSV de empenhos gerado em: ${outCommitCsvPath}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

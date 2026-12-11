const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  // Buscar ATA do processo 1809/2025
  const ata = await prisma.ata.findFirst({
    where: {
      proposal: {
        bid: {
          numeroProcesso: '1809/2025'
        }
      }
    },
    include: {
      items: {
        include: {
          bidItem: true
        }
      },
      proposal: {
        include: {
          items: true,
          bid: true
        }
      }
    }
  });

  if (!ata) {
    console.log('ATA não encontrada para o processo 1809/2025');
    return;
  }

  console.log(`\n=== Corrigindo ATA ${ata.numero} - Processo ${ata.proposal.bid.numeroProcesso} ===\n`);

  // Para cada item da ATA, buscar o proposalItem correspondente e atualizar com valorCotacao
  for (const ataItem of ata.items) {
    const proposalItem = ata.proposal.items.find(pi => {
      // Encontrar pelo bidItemId ou pela descrição
      return pi.bidItemId === ataItem.bidItemId || 
             (pi.descricaoItem === ataItem.bidItem?.description);
    });

    if (proposalItem) {
      const valorCorreto = proposalItem.valorCotacao || proposalItem.valorUnitario;
      
      console.log(`\nItem: ${ataItem.bidItem?.description}`);
      console.log(`  Valor Atual na ATA: R$ ${ataItem.valorUnitario.toFixed(2)}`);
      console.log(`  Valor Correto (valorCotacao): R$ ${valorCorreto.toFixed(2)}`);
      console.log(`  Quantidade: ${ataItem.quantidadeContratada}`);
      console.log(`  Total Atual: R$ ${(ataItem.quantidadeContratada * ataItem.valorUnitario).toFixed(2)}`);
      console.log(`  Total Correto: R$ ${(ataItem.quantidadeContratada * valorCorreto).toFixed(2)}`);

      if (ataItem.valorUnitario !== valorCorreto) {
        await prisma.ataItem.update({
          where: { id: ataItem.id },
          data: { valorUnitario: valorCorreto }
        });
        console.log(`  ✓ Atualizado!`);
      } else {
        console.log(`  ✓ Já está correto`);
      }
    }
  }

  // Calcular novos totais
  const ataAtualizada = await prisma.ata.findUnique({
    where: { id: ata.id },
    include: {
      items: true
    }
  });

  const valorTotal = ataAtualizada.items.reduce((sum, item) => 
    sum + (item.quantidadeContratada * item.valorUnitario), 0
  );

  const emAberto = ataAtualizada.items.reduce((sum, item) => 
    sum + ((item.quantidadeContratada - item.quantidadeEmpenhada) * item.valorUnitario), 0
  );

  console.log(`\n=== TOTAIS ATUALIZADOS ===`);
  console.log(`Valor Total: R$ ${valorTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`);
  console.log(`Em Aberto: R$ ${emAberto.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`);
  console.log(`\nValor esperado: R$ 1.304.790,55`);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());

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
      proposal: {
        include: {
          bid: {
            select: {
              numeroProcesso: true,
              orgao: true
            }
          }
        }
      },
      items: {
        include: {
          bidItem: {
            select: {
              description: true,
              unit: true
            }
          }
        }
      }
    }
  });

  if (!ata) {
    console.log('ATA não encontrada para o processo 1809/2025');
    return;
  }

  console.log(`\n=== ATA ${ata.numero} - Processo ${ata.proposal.bid.numeroProcesso} ===\n`);

  let valorTotalCalculado = 0;
  let valorEmAbertoCalculado = 0;

  console.log('Itens da ATA:');
  ata.items.forEach((item, index) => {
    const totalItem = item.quantidadeContratada * item.valorUnitario;
    const emAbertoItem = (item.quantidadeContratada - item.quantidadeEmpenhada) * item.valorUnitario;
    
    valorTotalCalculado += totalItem;
    valorEmAbertoCalculado += emAbertoItem;

    console.log(`\nItem ${index + 1}:`);
    console.log(`  Descrição: ${item.bidItem?.description || 'N/A'}`);
    console.log(`  Qtd Contratada: ${item.quantidadeContratada}`);
    console.log(`  Qtd Empenhada: ${item.quantidadeEmpenhada}`);
    console.log(`  Valor Unitário: R$ ${item.valorUnitario.toFixed(2)}`);
    console.log(`  Total Item: R$ ${totalItem.toFixed(2)}`);
    console.log(`  Em Aberto Item: R$ ${emAbertoItem.toFixed(2)}`);
  });

  console.log(`\n=== TOTAIS ===`);
  console.log(`Valor Total: R$ ${valorTotalCalculado.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  console.log(`Em Aberto: R$ ${valorEmAbertoCalculado.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  console.log(`\nValor esperado: R$ 1.304.790,55`);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());

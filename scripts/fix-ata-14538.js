const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function fixAta() {
  try {
    // Buscar a ATA
    const ata = await prisma.ata.findFirst({
      where: { numero: '14538/2025' },
      include: {
        items: {
          include: {
            bidItem: true
          }
        },
        proposal: {
          include: {
            items: true
          }
        }
      }
    });

    if (!ata) {
      console.log('ATA não encontrada');
      return;
    }

    console.log('ATA encontrada:', ata.id);
    console.log('Itens da ATA:', ata.items.length);
    console.log('Itens da proposta:', ata.proposal.items.length);

    // Criar um mapa de bidItemId -> proposalItem
    const proposalItemsMap = new Map();
    for (const pItem of ata.proposal.items) {
      if (pItem.bidItemId) {
        proposalItemsMap.set(pItem.bidItemId, pItem);
      }
    }

    // Atualizar cada item da ATA
    for (const ataItem of ata.items) {
      const proposalItem = proposalItemsMap.get(ataItem.bidItemId);
      
      if (proposalItem) {
        const valorUnitario = proposalItem.valorUnitario || proposalItem.valorCotacao || 0;
        
        console.log(`Atualizando item ${ataItem.id}:`);
        console.log(`  bidItemId: ${ataItem.bidItemId}`);
        console.log(`  valor atual: ${ataItem.valorUnitario}`);
        console.log(`  novo valor: ${valorUnitario}`);
        
        await prisma.ataItem.update({
          where: { id: ataItem.id },
          data: {
            valorUnitario: valorUnitario,
            marca: proposalItem.marca || ataItem.marca,
            modelo: proposalItem.modelo || ataItem.modelo
          }
        });
        
        console.log('  ✓ Atualizado');
      } else {
        console.log(`Item ${ataItem.id} não tem correspondente na proposta`);
      }
    }

    console.log('\n✓ Correção concluída!');
    
    // Verificar resultado
    const ataUpdated = await prisma.ata.findFirst({
      where: { numero: '14538/2025' },
      include: {
        items: {
          include: {
            bidItem: true
          }
        }
      }
    });

    console.log('\nValores atualizados:');
    for (const item of ataUpdated.items) {
      console.log(`  ${item.bidItem.description.substring(0, 50)}...`);
      console.log(`    Valor: R$ ${item.valorUnitario}`);
      console.log(`    Marca: ${item.marca || '—'}`);
      console.log(`    Modelo: ${item.modelo || '—'}`);
    }

  } catch (error) {
    console.error('Erro:', error);
  } finally {
    await prisma.$disconnect();
  }
}

fixAta();

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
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
          items: true
        }
      }
    }
  });

  if (!ata) {
    console.log('ATA não encontrada');
    return;
  }

  console.log('\n=== TODOS OS CAMPOS DOS PROPOSAL ITEMS ===\n');
  
  let totalValorOrcado = 0;
  let totalValorUnitario = 0;
  let totalValorCotacao = 0;
  let totalValorTotal = 0;
  let totalValorVenda = 0;

  ata.proposal.items.forEach((item, index) => {
    console.log(`Item ${index + 1}:`);
    console.log(`  Descrição: ${item.descricaoItem?.substring(0, 60)}...`);
    console.log(`  Quantidade: ${item.quantidadeItem}`);
    console.log(`  valorOrcado: R$ ${item.valorOrcado?.toFixed(2)}`);
    console.log(`  valorUnitario: R$ ${item.valorUnitario?.toFixed(2)}`);
    console.log(`  valorCotacao: R$ ${item.valorCotacao?.toFixed(2)}`);
    console.log(`  valorTotal: R$ ${item.valorTotal?.toFixed(2)}`);
    
    const qtd = item.quantidadeItem || 0;
    totalValorOrcado += qtd * (item.valorOrcado || 0);
    totalValorUnitario += qtd * (item.valorUnitario || 0);
    totalValorCotacao += qtd * (item.valorCotacao || 0);
    totalValorTotal += (item.valorTotal || 0);
    
    console.log(`  Calc (qtd × valorOrcado): R$ ${(qtd * (item.valorOrcado || 0)).toFixed(2)}`);
    console.log(`  Calc (qtd × valorUnitario): R$ ${(qtd * (item.valorUnitario || 0)).toFixed(2)}`);
    console.log(`  Calc (qtd × valorCotacao): R$ ${(qtd * (item.valorCotacao || 0)).toFixed(2)}`);
    console.log('');
  });

  console.log('=== TOTAIS ===');
  console.log(`Total (qtd × valorOrcado): R$ ${totalValorOrcado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`);
  console.log(`Total (qtd × valorUnitario): R$ ${totalValorUnitario.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`);
  console.log(`Total (qtd × valorCotacao): R$ ${totalValorCotacao.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`);
  console.log(`Total (soma valorTotal): R$ ${totalValorTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`);
  console.log(`\nValor esperado: R$ 1.304.790,55`);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function resetEmpenhadaToAberto() {
  try {
    console.log('🔄 Resetando quantidades empenhadas para Em Aberto...');

    // Atualizar todos os itens de ATA, zerando quantidadeEmpenhada
    const result = await prisma.ataItem.updateMany({
      where: {
        quantidadeEmpenhada: {
          gt: 0
        }
      },
      data: {
        quantidadeEmpenhada: 0
      }
    });

    console.log(`✅ ${result.count} itens atualizados - quantidadeEmpenhada resetada para 0`);
    console.log('✅ Todas as quantidades agora estão Em Aberto');

  } catch (error) {
    console.error('❌ Erro ao resetar quantidades:', error);
  } finally {
    await prisma.$disconnect();
  }
}

resetEmpenhadaToAberto();

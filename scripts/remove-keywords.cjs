const { PrismaClient } = require('@prisma/client')
const prisma = new PrismaClient()

async function removeKeywords() {
  const deleted = await prisma.pncpKeyword.deleteMany({
    where: { keyword: 'computador' }
  })
  
  console.log(`\n✅ Removidas ${deleted.count} keyword(s)`)
  console.log('   Agora o sistema buscará TODAS as licitações sem filtro\n')
  
  await prisma.$disconnect()
}

removeKeywords()

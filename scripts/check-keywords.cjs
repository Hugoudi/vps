const { PrismaClient } = require('@prisma/client')
const prisma = new PrismaClient()

async function check() {
  const keywords = await prisma.pncpKeyword.findMany()
  
  console.log(`\n📝 Total de keywords: ${keywords.length}`)
  
  if (keywords.length === 0) {
    console.log('   Nenhuma keyword cadastrada\n')
  } else {
    console.log('\nKeywords cadastradas:')
    keywords.forEach(k => {
      console.log(`   - "${k.keyword}" (${k.isActive ? 'ativa' : 'inativa'}) - Org: ${k.organizationId}`)
    })
    console.log()
  }
  
  await prisma.$disconnect()
}

check()

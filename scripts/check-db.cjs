const { PrismaClient } = require('@prisma/client')
const prisma = new PrismaClient()

async function check() {
  const count = await prisma.pncpNotification.count()
  console.log('Total notificações no banco:', count)
  
  if (count > 0) {
    const sample = await prisma.pncpNotification.findMany({ take: 3 })
    console.log('\nPrimeiras 3 notificações:')
    sample.forEach(n => {
      console.log(`- ${n.orgaoNome} (${n.uf}) - ${n.objeto.slice(0, 50)}...`)
    })
  }
  
  await prisma.$disconnect()
}

check()

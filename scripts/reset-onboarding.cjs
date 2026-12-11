require('dotenv').config({ path: '.env.local' });
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

prisma.user.updateMany({
  where: { email: 'hugovieira1981@gmail.com' },
  data: { lastSeenAt: null },
}).then((r) => {
  console.log('Atualizado:', r.count, 'usuario(s)');
}).catch((e) => {
  console.error('Erro:', e.message);
}).finally(() => {
  prisma.$disconnect();
});

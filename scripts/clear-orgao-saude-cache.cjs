const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
async function main() {
  const r = await p.orgaoSaude.deleteMany({});
  console.log('Cache OrgaoSaude limpo:', r.count, 'registros removidos');
}
main().finally(() => p.$disconnect());

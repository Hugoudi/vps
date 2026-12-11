const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
async function main() {
  const prompts = await p.promptConfig.findMany();
  console.log('Total prompts:', prompts.length);
  prompts.forEach(x => console.log('-', x.name, '| ativo:', x.isActive));
}
main().finally(() => p.$disconnect());

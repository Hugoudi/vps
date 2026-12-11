const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
async function main() {
  const count = await p.importJob.count();
  console.log('ImportJobs total:', count);
  const jobs = await p.importJob.findMany({ take: 5, select: { id: true, orgao: true, organizationId: true, createdAt: true } });
  console.log('Jobs:', JSON.stringify(jobs, null, 2));
  const user = await p.user.findFirst({ select: { id: true, organizationId: true, email: true } });
  console.log('Primeiro usuario:', JSON.stringify(user, null, 2));
}
main().finally(() => p.$disconnect());

import { PrismaClient } from '@prisma/client';

async function main() {
  const prisma = new PrismaClient();
  const jobs = await prisma.importJob.findMany({ select: { id: true, log: true } });
  for (const job of jobs) {
    console.log('ID:', job.id);
    console.log('LOG:', JSON.stringify(job.log, null, 2));
    console.log('-----------------------------');
  }
  await prisma.$disconnect();
}

main();

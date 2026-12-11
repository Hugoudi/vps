import { PrismaClient } from '@prisma/client';
const db = new PrismaClient();
const xs = await db.pncpNotification.findMany({
  where: { OR: [
    { objeto: { contains: 'FELIPE', mode: 'insensitive' } },
    { orgaoNome: { contains: 'FELIPE', mode: 'insensitive' } },
  ]},
  take: 12,
  select: { id: true, orgaoNome: true, uf: true, cidade: true, objeto: true, pncpUrl: true, modalidadeNome: true },
});
console.log('total:', xs.length);
for (const x of xs) console.log(x.uf, x.cidade, '|', (x.orgaoNome||'').slice(0,45), '|', (x.objeto||'').slice(0,60), '|', (x.pncpUrl||'').slice(-40));
await db.$disconnect();

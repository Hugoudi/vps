import { PrismaClient } from '@prisma/client';
const db = new PrismaClient();
const msgs = await db.whatsJourneyMessage.findMany({
  where: { createdAt: { gte: new Date('2026-11-17T00:00:00Z') }, kind: { in: ['step','hot_checkout','nudge'] } },
  orderBy: { createdAt: 'asc' },
  include: { journey: { include: { organization: { select: { name: true } } } } },
  take: 40
});
for (const m of msgs)
  console.log(`=== ${m.journey.organization?.name?.slice(0,40)} | ${m.kind} s${m.step} | ${new Date(m.createdAt).toISOString().slice(5,16)}\n${m.text}\n`);
await db.$disconnect();

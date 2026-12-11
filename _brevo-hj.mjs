import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const hoje = new Date(); hoje.setUTCHours(0,0,0,0);
const por = await prisma.$queryRaw`
  SELECT COALESCE(data->>'provider','sem-tag') as provider, count(*)::int n
  FROM "FunnelEvent" WHERE event='email:sent' AND "createdAt" >= ${hoje} GROUP BY 1`;
const total = await prisma.funnelEvent.count({ where: { event: "email:sent", createdAt: { gte: hoje } } });
const seq = await prisma.outreachSequence.count({ where: { createdAt: { gte: hoje } } });
console.log(JSON.stringify({ porProviderTag: por, totalSent: total, sequences: seq }, null, 2));
await prisma.$disconnect();

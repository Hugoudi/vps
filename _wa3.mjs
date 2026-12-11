import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const r = await prisma.$queryRaw`
  SELECT count(*)::int total,
         count(*) FILTER (WHERE "sentAt" IS NOT NULL)::int enviadas,
         max("sentAt") as ultima_enviada
  FROM "WhatsJourneyMessage"`;
const pend = await prisma.whatsJourneyMessage.count({ where: { sentAt: null } });
console.log(JSON.stringify({ ...r[0], pendentesSemSent: pend }, null, 2));
await prisma.$disconnect();

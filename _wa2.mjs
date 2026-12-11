import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const msgs = await prisma.whatsJourneyMessage.findMany({
  orderBy: { createdAt: "desc" }, take: 15,
  include: { journey: { include: { organization: { select: { name: true } } } } },
});
console.log(JSON.stringify(msgs, null, 2).slice(0, 4000));
await prisma.$disconnect();

import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const models = Object.keys(prisma).filter(k => !k.startsWith("_") && !k.startsWith("$"));
console.log("modelos notif/digest:", models.filter(m => /notif|digest|bid|alert/i.test(m)));
const [notifs, notifs24h, keywords, bids24h] = await Promise.all([
  prisma.pncpNotification.count().catch(() => -1),
  prisma.pncpNotification.count({ where: { createdAt: { gte: new Date(Date.now()-86400000) } } }).catch(() => -1),
  prisma.pncpKeyword.count().catch(() => -1),
  prisma.bid.count({ where: { createdAt: { gte: new Date(Date.now()-86400000) } } }).catch(() => -1),
]);
const ultimas = await prisma.pncpNotification.findMany({
  orderBy: { createdAt: "desc" }, take: 5,
  select: { createdAt: true },
}).catch(() => []);
console.log(JSON.stringify({ notifsTotal: notifs, notifs24h, keywords, bids24h, ultimasNotifs: ultimas }, null, 2));
await prisma.$disconnect();

import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const hoje = new Date(); hoje.setUTCHours(0,0,0,0);

const js = await prisma.whatsJourney.findMany({
  where: { createdAt: { gte: new Date("2026-11-18") } },
  include: { organization: { select: { name: true, user: { select: { name: true, email: true, whatsappNumber: true } } } },
             messages: { orderBy: { createdAt: "desc" }, take: 3 } },
  orderBy: { createdAt: "desc" },
});
console.log(JSON.stringify(js.map(j => ({
  org: j.organization?.name,
  email: j.organization?.user?.[0]?.email,
  zap: j.organization?.user?.[0]?.whatsappNumber,
  criada: j.createdAt,
  stage: j.stage,
  msgs: j.messages.map(m => `${m.createdAt.toISOString().slice(5,16)} ${m.direction}/${m.type}: ${(m.content||"").slice(0,60)}`),
})), null, 2));
await prisma.$disconnect();

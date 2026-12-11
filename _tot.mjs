import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const hoje = new Date(); hoje.setUTCHours(0,0,0,0);
const sent = await prisma.funnelEvent.count({ where: { event: "email:sent", createdAt: { gte: hoje } } });
const del = await prisma.funnelEvent.count({ where: { event: "email:delivered", createdAt: { gte: hoje } } });
console.log(JSON.stringify({ sentHoje: sent, deliveredHoje: del }));
await prisma.$disconnect();

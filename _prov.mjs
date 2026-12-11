import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const hoje = new Date(); hoje.setUTCHours(0,0,0,0);
const r = await prisma.$queryRaw`
  SELECT COALESCE(data->>'provider','resend') as provider, count(*)::int n
  FROM "FunnelEvent" WHERE event='email:sent' AND "createdAt" >= ${hoje} GROUP BY 1`;
console.log(r);
await prisma.$disconnect();

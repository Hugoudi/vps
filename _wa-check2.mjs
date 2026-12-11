import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const ini = new Date(); ini.setHours(0,0,0,0);
const ucols = await prisma.$queryRawUnsafe(`SELECT column_name FROM information_schema.columns WHERE table_name='User' AND column_name ILIKE '%whats%'`);
console.log('user cols:', ucols.map(c=>c.column_name));
const users = await prisma.$queryRawUnsafe(`
  SELECT u.name, u.email, u."whatsappNumber", o.name AS org, o."createdAt"
  FROM "User" u JOIN "Organization" o ON o.id=u."organizationId"
  WHERE o."createdAt">=$1 ORDER BY o."createdAt"`, ini);
for (const u of users) console.log(u.createdAt.toISOString().slice(11,16), (u.org||'').slice(0,38).padEnd(40), '| wa:', u.whatsappNumber||'-', '|', u.email);
await prisma.$disconnect();

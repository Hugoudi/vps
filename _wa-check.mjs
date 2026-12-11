import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const ini = new Date(); ini.setHours(0,0,0,0);
const cols = await prisma.$queryRawUnsafe(`SELECT column_name FROM information_schema.columns WHERE table_name='Organization' AND (column_name ILIKE '%whats%' OR column_name ILIKE '%phone%' OR column_name ILIKE '%tel%')`);
console.log('cols:', cols.map(c=>c.column_name));
const orgs = await prisma.$queryRawUnsafe(`SELECT id,name,"createdAt",status,"trialEndsAt" FROM "Organization" WHERE "createdAt">=$1 ORDER BY "createdAt"`, ini);
for (const o of orgs) console.log(o.createdAt.toISOString().slice(11,16), o.name.slice(0,40).padEnd(42), o.status);
await prisma.$disconnect();

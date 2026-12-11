import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const ini = new Date(); ini.setHours(0,0,0,0);
// todos os campos de User e Organization que possam ter telefone/whatsapp
const uc = await prisma.$queryRawUnsafe(`SELECT column_name FROM information_schema.columns WHERE table_name='User'`);
const oc = await prisma.$queryRawUnsafe(`SELECT column_name FROM information_schema.columns WHERE table_name='Organization'`);
console.log('User cols:', uc.map(c=>c.column_name).join(', '));
console.log('Org cols:', oc.map(c=>c.column_name).join(', '));
// dados do signup nos eventos funnel
const ev = await prisma.$queryRawUnsafe(`SELECT event, data, email FROM "FunnelEvent" WHERE "createdAt">=$1 AND event IN ('signup:complete','onboarding:whatsapp','onboarding:step','onboarding:setup') ORDER BY "createdAt"`, ini);
for (const e of ev) console.log(e.createdAt?.toISOString?.().slice(11,16), e.event, '|', e.email, '|', JSON.stringify(e.data)?.slice(0,200));
await prisma.$disconnect();

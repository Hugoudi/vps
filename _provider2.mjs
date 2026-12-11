import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const ini = new Date(); ini.setHours(0,0,0,0);
const rows = await prisma.$queryRawUnsafe(`
  SELECT data FROM "FunnelEvent" WHERE event='email:sent' AND "createdAt" >= $1`, ini);
const por = {};
for (const r of rows) {
  const mid = r.data?.messageId ?? "";
  const dom = mid.includes("mailin.fr") ? "brevo" : mid.includes("resend") ? "resend" : mid ? "outro:"+mid.slice(0,40) : "sem-messageId";
  por[dom] = (por[dom]??0)+1;
}
console.log("total:", rows.length);
console.table(por);
await prisma.$disconnect();

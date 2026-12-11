import dotenv from "dotenv"; dotenv.config({ path: ".env.vercel-prod" });
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
const org = await prisma.organization.findFirst({
  where: { name: { contains: "ONGARATTO" } },
  include: { pncpKeyword: { where: { isActive: true }, orderBy: { createdAt: "asc" } }, company: { select: { cnpj: true, cidade: true, uf: true } } },
});
console.log("org:", org.name, "| status:", org.status, "| cnpj:", org.company?.cnpj, "|", org.company?.cidade, org.company?.uf);
console.log(`keywords ativas: ${org.pncpKeyword.length}`);
for (const k of org.pncpKeyword) console.log(`  "${k.keyword}" uf=${k.uf ?? "-"} cidade=${k.cidade ?? "-"} ativa=${k.isActive} criada=${k.createdAt.toISOString().slice(5,16)}`);
// notificações geradas
const notifs = await prisma.pncpNotification.count({ where: { organizationId: org.id } });
console.log("notificações:", notifs);
await prisma.$disconnect();

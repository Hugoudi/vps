// Cria org TRIAL de teste com o whatsapp do dono e dispara a abertura do vendedor.
import { PrismaClient } from "@prisma/client";
import { sendText } from "./scripts/wa-evo-service.mjs";

const prisma = new PrismaClient();
const NUM = "5534991981085";

const org = await prisma.organization.upsert({
  where: { slug: "teste-venda-devin" },
  create: {
    name: "Padaria Pão Quente (teste)",
    slug: "teste-venda-devin",
    status: "TRIAL",
    trialEndsAt: new Date(Date.now() + 7 * 864e5),
    plan: "FREE",
  },
  update: {},
});

const email = "teste-venda-devin@liciteagora.local";
const existente = await prisma.user.findFirst({ where: { email } });
if (existente) {
  await prisma.user.update({ where: { id: existente.id }, data: { whatsappNumber: NUM, organizationId: org.id } });
} else {
  await prisma.user.create({ data: { email, name: "Teste Venda", password: "teste", whatsappNumber: NUM, organizationId: org.id } });
}

console.log("org:", org.id, org.name, org.status);

const abertura =
  "Oi! Aqui é da equipe LiciteAgora 👋 Vi que você entrou no teste — " +
  "o radar já achou editais abertos pro seu nicho. Como você acompanha os editais hoje?";

await sendText(NUM, abertura);
console.log("abertura enviada pra", NUM);
await prisma.$disconnect();

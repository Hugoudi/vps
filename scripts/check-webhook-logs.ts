import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const logs = await prisma.mercadoPagoWebhookLog.findMany({
    orderBy: { receivedAt: "desc" },
    take: 10,
    select: { id: true, eventType: true, status: true, paymentId: true, receivedAt: true, errorMessage: true },
  });
  console.table(logs);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });

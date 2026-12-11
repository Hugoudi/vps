/**
 * Gera o lote da jornada WhatsApp LOCALMENTE — mesma lógica do cron
 * /api/cron/wa-journey, sem esperar o agendamento da Vercel.
 *
 *   npx tsx scripts/wa-jornada-gerar.ts
 *
 * Depois rode: node scripts/wa-jornada-hoje.mjs   (lista os links)
 */
import { prisma } from "../lib/db";
import { runWaJourneyDaily } from "../lib/wa-journey";

(async () => {
  const stats = await runWaJourneyDaily();
  console.log("wa-journey:", JSON.stringify(stats));
  await prisma.$disconnect();
})().catch((e) => {
  console.error("ERR:", e.message ?? e);
  process.exit(1);
});

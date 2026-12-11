/**
 * Follow-ups da cadência (D4, D8, D14, D21) — execução local.
 *
 * Roda depois do pipeline-diario (ou sozinho). Processa as sequências
 * OutreachSequence PENDING cujo nextStepAt já venceu, com a cadência
 * ancorada na data do D1. Landing recovery usa cadência própria (2 toques).
 *
 * Uso:
 *   npx tsx pipeline/followup.ts [max]     # max = teto por execução (default 100)
 *   npx tsx pipeline/followup.ts --dry-run # só conta os pendentes, não envia
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { prisma } from "@/lib/db";
import { runOutreachFollowup } from "@/lib/outreach-followup";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const max = parseInt(args.find((a) => /^\d+$/.test(a)) ?? "100", 10);

(async () => {
  const pendentes = await prisma.outreachSequence.count({
    where: { status: "PENDING", nextStepAt: { lte: new Date() }, step: { gte: 2, lte: 5 } },
  });
  console.log(`Follow-ups pendentes: ${pendentes} (processando até ${max})`);

  if (dryRun) {
    const porStep = await prisma.outreachSequence.groupBy({
      by: ["step"],
      where: { status: "PENDING", nextStepAt: { lte: new Date() } },
      _count: true,
    });
    console.log(porStep);
    await prisma.$disconnect();
    return;
  }

  const r = await runOutreachFollowup({ maxPerRun: max });
  console.log(
    `enviados: ${r.enviados} · falhas: ${r.falhas} · optout: ${r.skippedOptOut} · já convertidos: ${r.skippedConverted}`
  );
  if (r.detalhes.falhas.length) console.log("falhas:", r.detalhes.falhas);
  await prisma.$disconnect();
})().catch((e) => { console.error("ERRO FATAL:", e); process.exit(1); });

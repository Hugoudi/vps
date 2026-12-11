/**
 * Dispara prospecção em loop até o alvo acumulado do dia.
 * Uso: npx tsx pipeline/enviar-ate-300.ts 300
 * Drena primeiro o dia 19/10; se não bastar, segue pro backlog
 * (ignorarData). verificarSmtp sempre ligado — zero bounce.
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { runProspeccaoEnvio } from "@/lib/prospeccao-envio";
import { prisma } from "@/lib/db";

const ALVO = parseInt(process.argv[2] ?? "300", 10);
const DATA = "2026-10-19";

// Envios reais de hoje = OutreachSequence com sentAt hoje (step 1 disparado)
async function enviadosHoje(): Promise<number> {
  return prisma.outreachSequence.count({
    where: { sentAt: { gte: new Date("2026-10-20T00:00:00Z") } },
  });
}

(async () => {
  const base = await enviadosHoje();
  console.log(`Enviados até agora: ${base} · alvo: ${ALVO}`);
  if (base >= ALVO) { console.log("Alvo já batido."); process.exit(0); }

  // Fase 1: drena o dia 19 (A,B,C — todos os tipos)
  for (let i = 0; i < 10; i++) {
    const falta = ALVO - (await enviadosHoje());
    if (falta <= 0) break;
    const r = await runProspeccaoEnvio({
      data: DATA, limite: falta, tiers: "A,B,C",
      provider: "brevo", verificarSmtp: true,
    });
    console.log(`[dia19] enviados=${r.enviados} falhas=${r.falhas} optout=${r.skippedOptOut} dup=${r.skippedDuplicados} inv=${r.skippedInvalido}`);
    if (!r.enviados) break;
  }

  // Fase 2: backlog (pendências de dias anteriores) até o alvo
  for (let i = 0; i < 20; i++) {
    const atual = await enviadosHoje();
    const falta = ALVO - atual;
    if (falta <= 0) break;
    const r = await runProspeccaoEnvio({
      ignorarData: true, limite: falta, tiers: "A,B,C",
      provider: "brevo", verificarSmtp: true,
    });
    console.log(`[backlog] enviados=${r.enviados} falhas=${r.falhas} optout=${r.skippedOptOut} dup=${r.skippedDuplicados} inv=${r.skippedInvalido}`);
    if (!r.enviados) break;
  }

  const fim = await enviadosHoje();
  console.log(`═══ Total acumulado: ${fim} (base ${base}) ═══`);
  await prisma.$disconnect();
})().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });

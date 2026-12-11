/**
 * Dispara o pacote validado (scripts/pacote-validado.json) em chunks
 * com circuit-breaker: pausa entre chunks p/ webhook de bounce;
 * >=1 bounce ou >=1 complaint aborta.
 *
 *   npx tsx scripts/disparar-pacote.mjs [--chunk=85] [--pausa-min=8]
 */
import "./_env-transport.mjs"; // PRIMEIRO: env + transporte Neon ws antes de lib/db
import { readFileSync } from "fs";
import { runProspeccaoEnvio } from "@/lib/prospeccao-envio";
import { prisma } from "@/lib/db";

const CHUNK  = parseInt(process.argv.find(a => a.startsWith("--chunk="))?.split("=")[1] ?? "85", 10);
const PAUSA  = parseInt(process.argv.find(a => a.startsWith("--pausa-min="))?.split("=")[1] ?? "8", 10);
const pacote = JSON.parse(readFileSync("scripts/pacote-validado.json", "utf8"));
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const inicio = new Date();
  console.log(`═══ DISPARO PACOTE — ${pacote.length} emails · chunks de ${CHUNK} · pausa ${PAUSA}min ═══`);
  let enviados = 0;
  const chunks = [];
  for (let i = 0; i < pacote.length; i += CHUNK) chunks.push(pacote.slice(i, i + CHUNK));

  for (let c = 0; c < chunks.length; c++) {
    const ids = chunks[c].map(x => x.numeroControlePNCP);
    console.log(`\n[${new Date().toLocaleTimeString("pt-BR")}] ── CHUNK ${c + 1}/${chunks.length} (${ids.length}) ──`);
    let res = null;
    for (let t = 1; t <= 3; t++) {
      try {
        res = await runProspeccaoEnvio({ contratos: ids, limite: 300, campanha: "pacote_validado" });
        break;
      } catch (e) {
        console.error(`   ⚠ tentativa ${t}/3: ${e.message?.slice(0, 120)}`);
        if (t < 3) await sleep(t * 30_000);
      }
    }
    if (!res) { console.error("⛔ chunk falhou 3× — abortando"); break; }
    enviados += res.enviados ?? 0;
    console.log(`   enviados: ${res.enviados} · falhas: ${res.falhas} · optout: ${res.skippedOptOut} · inválidos: ${res.skippedInvalido} · dup: ${res.skippedDuplicados}`);
    console.log(`   ACUMULADO: ${enviados}/${pacote.length}`);
    if (c === chunks.length - 1) break;

    console.log(`   pausando ${PAUSA}min (webhook de bounce)...`);
    await sleep(PAUSA * 60_000);
    let bounced = 0, complaints = 0;
    for (let t = 1; t <= 3; t++) {
      try {
        [bounced, complaints] = await Promise.all([
          prisma.funnelEvent.count({ where: { event: "email:bounced",   createdAt: { gte: inicio } } }),
          prisma.funnelEvent.count({ where: { event: "email:complaint", createdAt: { gte: inicio } } }),
        ]).then(([b, c2]) => [b, c2]);
        break;
      } catch (e) {
        console.error(`   ⚠ check bounce ${t}/3: ${e.message?.slice(0, 80)}`);
        await sleep(30_000);
      }
    }
    console.log(`   bounce: ${bounced} · complaints: ${complaints}`);
    if (complaints >= 1) { console.error("⛔ ABORT: complaint — parando."); break; }
    if (bounced >= 1)    { console.error("⛔ ABORT: bounce — política zero-bounce."); break; }
  }
  console.log(`\n═══ FIM — ${enviados} enviados ═══`);
  await prisma.$disconnect();
}

main().catch(e => { console.error("FATAL:", e); process.exit(1); });

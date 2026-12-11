/**
 * Disparo local do pipeline de prospecção (backlog) com zero-bounce.
 *
 *   npx tsx scripts/rodar-prospeccao-hoje.ts [--limite=100] [--data=YYYY-MM-DD]
 *
 * Equivalente local do /api/cron/prospeccao-diaria, mas:
 *   - ignorarData:=true  → backlog (ontem zera rápido; o estoque está nos
 *     dias anteriores). Com --data=YYYY-MM-DD roda o recorte de um dia.
 *   - verificarSmtp:true → probe SMTP real antes de cada envio; só envia
 *     mailbox_exists confirmado. Morto/catch-all/descartável → EmailOptOut.
 *   - provider "auto"    → chain Resend→Brevo do lib.
 *
 * Env: carrega .env.vercel-prod (DATABASE_URL prod + RESEND_API_KEY real).
 * SMTP probe exige porta 25 de saída liberada na rede local.
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });

import { runProspeccaoEnvio } from "../lib/prospeccao-envio";

const arg = (k: string) =>
  process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];

const LIMITE = parseInt(arg("limite") ?? "100", 10);
const DATA   = arg("data");
const TRANSIENT = process.argv.includes("--transient"); // envia mesmo quando o probe SMTP não confirma (timeout/greylist)

async function main() {
  console.log(`═══ PIPELINE PROSPECÇÃO — limite ${LIMITE}${DATA ? ` · data ${DATA}` : " · backlog"} · zero-bounce ${TRANSIENT ? "RELAXADO (transient envia)" : "ON"} ═══`);
  const t0 = Date.now();

  const result = await runProspeccaoEnvio({
    limite: LIMITE,
    valorMinimo: 5000,
    campanha: "prospeccao_diaria",
    ignorarData: !DATA,
    ...(DATA ? { data: DATA } : {}),
    verificarSmtp: true,
    aceitarTransient: TRANSIENT,
    tiposPrioritarios: [
      "Empenho",
      "Ata de Registro de Preços",
      "Contrato (termo inicial)",
      "Carta Contrato",
      "Termo de Adesão",
    ],
  });

  const min = ((Date.now() - t0) / 60000).toFixed(1);
  console.log("\n═══ RESULTADO ═══");
  console.log(JSON.stringify({
    ok: result.ok,
    msg: result.msg,
    totalPendente: result.totalPendente,
    enviados: result.enviados,
    falhas: result.falhas,
    skippedOptOut: result.skippedOptOut,
    skippedInvalido: result.skippedInvalido,
    skippedDuplicados: result.skippedDuplicados,
    skippedDetalhes: result.skippedDetalhes?.slice(0, 30),
    minutos: min,
  }, null, 2));
}

main().catch((e) => {
  console.error("FATAL:", e);
  process.exit(1);
});

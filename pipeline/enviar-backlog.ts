/**
 * Envio de backlog — dispara prospecção sobre pendências ANTIGAS, sem o
 * recorte de dataPublicacao do pipeline-diario.
 *
 * Uso:
 *   npx tsx pipeline/enviar-backlog.ts --tipos=atas --limite=100
 *
 * Flags:
 *   --tipos=atas,empenhos,contratos,outros   recorte de tipo (default: todos)
 *   --limite=N                               máximo de envios (default: 100)
 *   --campanha=nome                          UTM campaign (default: backlog_local)
 *   --tiers=B,C                              filtro de lead score
 *   --valor-min=N                            valor mínimo R$ (default: lib = 5000)
 *   --valor-max=N                            valor máximo R$ (default: lib = 500000)
 *   --teste                                  envia 1 email de teste e sai
 *   --teste-to=email                         destino do envio de teste
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { runProspeccaoEnvio } from "@/lib/prospeccao-envio";
import { prisma } from "@/lib/db";

function flagStr(name: string, def: string): string {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.split("=")[1] : def;
}

const TIPOS    = flagStr("tipos", "");
const TIERS    = flagStr("tiers", "");
const LIMITE   = Math.min(300, Math.max(1, parseInt(flagStr("limite", "100"), 10)));
const CAMPANHA = flagStr("campanha", `backlog_local${TIPOS ? `_${TIPOS.replace(",", "-")}` : ""}`);
const VALOR_MIN = process.argv.some((x) => x.startsWith("--valor-min="))
  ? parseInt(flagStr("valor-min", "0"), 10) : undefined;
const VALOR_MAX = process.argv.some((x) => x.startsWith("--valor-max="))
  ? parseInt(flagStr("valor-max", "0"), 10) : undefined;
const TESTE    = process.argv.includes("--teste");
const TESTE_TO = flagStr("teste-to", "") || undefined;

async function main() {
  console.log(`Enviando até ${LIMITE} emails do backlog (tipos=${TIPOS || "todos"}, tiers=${TIERS || "todos"}, valor=${VALOR_MIN ?? "def"}-${VALOR_MAX ?? "def"}, campanha=${CAMPANHA}${TESTE ? ", TESTE" : ""})...`);
  const res = await runProspeccaoEnvio({
    limite:      LIMITE,
    tipos:       TIPOS || undefined,
    tiers:       TIERS || undefined,
    valorMinimo: VALOR_MIN,
    valorMaximo: VALOR_MAX,
    teste:       TESTE || undefined,
    testeTo:     TESTE_TO,
    campanha:    CAMPANHA,
    ignorarData: true,
    // Backlog não passa pela etapa de validação do pipeline-diario —
    // probe SMTP (RCPT) roda inline aqui, senão entram mailboxes mortos.
    verificarSmtp: true,
  });
  console.log(`enviados: ${res.enviados} · falhas: ${res.falhas} · optout: ${res.skippedOptOut} · inválidos: ${res.skippedInvalido} · dup: ${res.skippedDuplicados}`);
  if (res.msg) console.log(res.msg);
  if (res.detalhes?.falhas?.length) {
    console.log("falhas:", res.detalhes.falhas.slice(0, 10));
  }
  await prisma.$disconnect();
}

main().catch((e) => { console.error("ERRO FATAL:", e); process.exit(1); });

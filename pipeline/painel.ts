/**
 * Painel de controle da prospecção — console interativo.
 *
 *   npx tsx pipeline/painel.ts      (ou pipeline\painel.bat)
 *
 * Fluxo: escolhe data → quantidade → tipos → tier → modo.
 * Mostra a fila real do Neon prod antes de disparar, e o resumo de
 * bounces/optouts pra acompanhar a meta de zero bounce.
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import * as readline from "readline";
import { spawn } from "child_process";
import { prisma } from "@/lib/db";
import { getYesterdayBrasil } from "@/lib/utils";

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
let rlClosed = false;
rl.on("close", () => { rlClosed = true; });
const ask = (q: string): Promise<string> =>
  new Promise((r) => {
    if (rlClosed) return r("");
    rl.question(q, (a) => r(a.trim()));
  });

const GRUPOS: Record<string, string> = { "1": "empenhos", "2": "atas", "3": "contratos", "4": "outros" };
const PRESET_PRINCIPAIS = "empenhos,atas,contratos"; // 5 = os três, sem Outros

async function statusDaFila(data: string) {
  const ini = new Date(data + "T00:00:00.000Z");
  const fim = new Date(data + "T23:59:59.999Z");
  const [total, comEmail, enviados, porTipo, porTier] = await Promise.all([
    prisma.pncpContratoCache.count({ where: { dataPublicacao: { gte: ini, lte: fim } } }),
    prisma.pncpContratoCache.count({
      where: { dataPublicacao: { gte: ini, lte: fim },
        OR: [{ emailFornecedor: { not: null } }, { pdfEmailExtraido: { not: null } }] },
    }),
    prisma.pncpContratoCache.count({
      where: { dataPublicacao: { gte: ini, lte: fim }, emailProspeccaoEnviadoEm: { not: null } },
    }),
    prisma.pncpContratoCache.groupBy({
      by: ["tipoContratoNome"], where: { dataPublicacao: { gte: ini, lte: fim } }, _count: true,
    }),
    prisma.pncpContratoCache.groupBy({
      by: ["prospeccaoTier"],
      where: { dataPublicacao: { gte: ini, lte: fim }, prospeccaoTier: { not: null } },
      _count: true,
    }),
  ]);
  console.log(`\n  Fila de ${data}: ${total} registros · ${comEmail} com email · ${enviados} já enviados`);
  if (porTipo.length)
    console.log("  Tipos: " + porTipo.map((t) => `${t.tipoContratoNome ?? "?"}:${t._count}`).join("  "));
  if (porTier.length)
    console.log("  Tiers marcados: " + porTier.map((t) => `${t.prospeccaoTier}:${t._count}`).join("  "));
}

async function resumoBounce() {
  const [optouts, bounces24h] = await Promise.all([
    prisma.emailOptOut.groupBy({ by: ["source"], _count: true }),
    prisma.funnelEvent.count({
      where: { event: "email:bounced", createdAt: { gte: new Date(Date.now() - 86400_000) } },
    }),
  ]);
  const total = optouts.reduce((s, o) => s + o._count, 0);
  console.log(`\n  Supressões: ${total} total — ` +
    (optouts.map((o) => `${o.source ?? "?"}:${o._count}`).join("  ") || "nenhuma"));
  console.log(`  Bounces últimas 24h: ${bounces24h}`);
}

function rodar(script: string, args: string[]): Promise<number> {
  return new Promise((resolve) => {
    const p = spawn("npx", ["tsx", script, ...args], { stdio: "inherit", shell: true });
    p.on("close", (c) => resolve(c ?? 1));
  });
}

async function main() {
  console.log("\n╔══════════════════════════════════════════════╗");
  console.log("║   PIPELINE DE PROSPECÇÃO — painel (Neon prod) ║");
  console.log("╚══════════════════════════════════════════════╝");

  const ontem = getYesterdayBrasil();
  const data = (await ask(`\nData de publicação [${ontem}]: `)) || ontem;

  await statusDaFila(data);
  await resumoBounce();

  const limite = (await ask("\nQuantidade de emails [100]: ")) || "100";

  console.log("\nTipos (separe por vírgula):");
  console.log("  1=Empenhos  2=Atas  3=Contratos  4=Outros");
  console.log("  5=Empenhos+Atas+Contratos (sem Outros)   [Enter=todos]");
  const tiposIn = await ask("Tipos: ");
  const tipos = tiposIn === "5"
    ? PRESET_PRINCIPAIS
    : tiposIn ? tiposIn.split(",").map((t) => GRUPOS[t.trim()]).filter(Boolean).join(",") : "";

  const tiers = (await ask("Tiers (A,B,C,D — combine ou Enter=todos): ")).toUpperCase();

  console.log("\nProvedor de envio:");
  console.log("  1=Resend  2=Brevo  [Enter=auto: Resend até o teto, depois Brevo]");
  const provIn = await ask("Provedor: ");
  const provider = provIn === "1" ? "resend" : provIn === "2" ? "brevo" : "";

  console.log("\nModo:");
  console.log("  [1] Só preparar — sync + valida (não envia)");
  console.log("  [2] Completo — sync + valida SMTP + envia");
  console.log("  [3] Só enviar — dados já no cache");
  console.log("  [4] Só marcar tiers no recorte");
  console.log("  [5] Só follow-ups (cadência D4/D8/D14/D21)");
  const modo = (await ask("Modo [1]: ")) || "1";

  // Envio real exige confirmação digitada — nunca por acidente/default
  const vaiEnviar = modo === "2" || modo === "3";
  if (vaiEnviar) {
    const conf = await ask(`\n⚠ Vai ENVIAR até ${limite} emails reais. Digite ENVIAR pra confirmar: `);
    if (conf !== "ENVIAR") {
      console.log("Cancelado — nada enviado.");
      rl.close();
      process.exit(0);
    }
  }

  rl.close();

  if (modo === "4") {
    await rodar("pipeline/marcar-tiers.ts", [data]);
    process.exit(0);
  }
  if (modo === "5") {
    await rodar("pipeline/followup.ts", [limite]);
    process.exit(0);
  }

  const args = [data, limite];
  if (tipos) args.push(`--tipos=${tipos}`);
  if (tiers) args.push(`--tiers=${tiers}`);
  if (provider) args.push(`--provider=${provider}`);
  if (modo === "1") args.push("--skip-send");
  if (modo === "3") args.push("--skip-sync", "--skip-validate");

  console.log(`\n> pipeline-diario ${args.join(" ")}\n`);
  const code = await rodar("pipeline/pipeline-diario.ts", args);
  process.exit(code);
}

main().catch((e) => { console.error(e); rl.close(); process.exit(1); });

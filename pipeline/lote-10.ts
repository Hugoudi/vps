/**
 * Lote 10 — envia backlog em fatias de 10 leads selecionados, com
 * circuit-breaker de bounce entre fatias (política: para no 1º bounce).
 *
 *   npx tsx pipeline/lote-10.ts [--lista=ARQ.json] [--pausa-min=3] [--meta=300]
 *
 * A lista é um JSON com { id: numeroControlePNCP } já filtrado fora:
 *   optout, usuários cadastrados, orgs existentes e cadências ativas.
 * A seleção via `contratos` mantém preflight (sintaxe+MX+descartável) e
 * a supressão por EmailOptOut dentro de runProspeccaoEnvio.
 *
 * Entre fatias aguarda o webhook do Resend entregar email:bounced /
 * email:complaint; qualquer um aborta o run.
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { runProspeccaoEnvio } from "@/lib/prospeccao-envio";
import { prisma } from "@/lib/db";
import fs from "fs";

function flagNum(name: string, def: number): number {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? parseInt(a.split("=")[1], 10) : def;
}
function flagStr(name: string, def: string): string {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.split("=")[1] : def;
}

const LISTA     = flagStr("lista", "../_tmp-placar/enviaveis-limpos.json");
const META      = flagNum("meta", 300);
const LOTE      = flagNum("lote", 10);
const PAUSA_MIN = flagNum("pausa-min", 3);
const CAMPANHA  = "lote10_backlog";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function bouncesDesde(inicio: Date) {
  const [bounced, complaints] = await Promise.all([
    prisma.funnelEvent.count({ where: { event: "email:bounced",   createdAt: { gte: inicio } } }),
    prisma.funnelEvent.count({ where: { event: "email:complaint", createdAt: { gte: inicio } } }),
  ]);
  return { bounced, complaints };
}

async function main() {
  const leads: { id: string; email: string }[] = JSON.parse(fs.readFileSync(LISTA, "utf8"));
  console.log(`═══ LOTE 10 — ${leads.length} leads na lista · meta ${META} · fatias de ${LOTE} · pausa ${PAUSA_MIN}min ═══`);

  const inicio = new Date();
  let totalEnviados = 0;
  let cursor = 0;
  let fatia = 0;

  while (cursor < leads.length && totalEnviados < META) {
    fatia++;
    const chunk = leads.slice(cursor, cursor + LOTE).map((l) => l.id);
    cursor += LOTE;
    const t0 = new Date();
    console.log(`\n[${t0.toLocaleTimeString("pt-BR")}] ── FATIA ${fatia} (${chunk.length} contratos) ──`);

    let res: Awaited<ReturnType<typeof runProspeccaoEnvio>> | null = null;
    for (let tentativa = 1; tentativa <= 3; tentativa++) {
      try {
        res = await runProspeccaoEnvio({
          contratos:   chunk,
          limite:      LOTE,
          campanha:    CAMPANHA,
          ignorarData: true,
        });
        break;
      } catch (e: any) {
        console.error(`   ⚠ tentativa ${tentativa}/3 falhou: ${e.message?.slice(0, 120)}`);
        if (tentativa < 3) await sleep(tentativa * 30_000);
      }
    }
    if (!res) { console.error("⛔ fatia falhou 3× — abortando"); break; }

    totalEnviados += res.enviados ?? 0;
    console.log(`   enviados: ${res.enviados} · falhas: ${res.falhas} · optout: ${res.skippedOptOut} · inválidos: ${res.skippedInvalido} · dup: ${res.skippedDuplicados}`);
    if (res.detalhes?.falhas?.length) console.log("   falhas:", res.detalhes.falhas.slice(0, 5));
    console.log(`   ACUMULADO: ${totalEnviados}/${META}`);
    if (res.msg) console.log(`   ${res.msg}`);
    if (totalEnviados >= META || cursor >= leads.length) break;

    console.log(`   pausando ${PAUSA_MIN}min (aguardando webhook de bounce)...`);
    await sleep(PAUSA_MIN * 60 * 1000);

    let bounced = 0, complaints = 0;
    for (let tentativa = 1; tentativa <= 3; tentativa++) {
      try {
        ({ bounced, complaints } = await bouncesDesde(inicio));
        break;
      } catch (e: any) {
        console.error(`   ⚠ check de bounce falhou (${tentativa}/3): ${e.message?.slice(0, 100)}`);
        await sleep(30_000);
      }
    }
    console.log(`   bounce até aqui: ${bounced} · complaints: ${complaints}`);
    if (complaints >= 1) { console.error("⛔ ABORT: complaint (spam report) — parando."); break; }
    if (bounced >= 1)    { console.error("⛔ ABORT: bounce detectado — política zero-bounce, parando."); break; }
  }

  console.log(`\n═══ FIM — ${totalEnviados} enviados via ${CAMPANHA} · ${fatia} fatias ═══`);
  await prisma.$disconnect();
}

main().catch((e) => { console.error("ERRO FATAL:", e); process.exit(1); });

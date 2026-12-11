/**
 * Lote D — escala ~300 emails em fatias com circuit-breaker de bounce.
 *
 *   npx tsx pipeline/lote-d.ts [--meta=300] [--fatias=8] [--pausa-min=30]
 *
 * Cada "fatia" = 1 chamada runProspeccaoEnvio(limite=300 LINHAS) — o envio
 * real é menor (dedup por empresa + supressão optout/bounce). Entre fatias
 * espera o webhook do Brevo entregar bounces; se a régua estourar, aborta
 * antes de queimar a lista e a reputação do domínio.
 *
 * Régua de aborto (por fatia):
 *   >=2 email:bounced    → para (bounce >~4% numa fatia de ~50)
 *   >=1 email:complaint  → para na hora (spam report é fatal)
 *
 * PC precisa ficar ligado durante as ~4h (fatias + pausas).
 * Ctrl+C aborta com segurança (leads já enviados estão marcados).
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });
import { runProspeccaoEnvio } from "@/lib/prospeccao-envio";
import { prisma } from "@/lib/db";

function flagNum(name: string, def: number): number {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? parseInt(a.split("=")[1], 10) : def;
}

const META      = flagNum("meta", 300);      // alvo total de envios
const FATIAS    = flagNum("fatias", 8);      // teto de fatias
const PAUSA_MIN = flagNum("pausa-min", 30);  // pausa entre fatias
const CAMPANHA  = "lote_d_escala";

const FILTRO = {
  limite:      300,                 // linhas de cache por fatia
  tipos:       undefined as string | undefined, // todos os tipos
  tiers:       "A,B,C",
  valorMinimo: 1000,
  valorMaximo: 500000,
  campanha:    CAMPANHA,
  ignorarData: true,
  verificarSmtp: true,              // probe SMTP segundos antes de cada envio
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function bouncesDesde(inicio: Date) {
  const [bounced, complaints] = await Promise.all([
    prisma.funnelEvent.count({ where: { event: "email:bounced",   createdAt: { gte: inicio } } }),
    prisma.funnelEvent.count({ where: { event: "email:complaint", createdAt: { gte: inicio } } }),
  ]);
  return { bounced, complaints };
}

async function main() {
  const inicio = new Date();
  console.log(`═══ LOTE D — meta ${META} envios · fatias limite=300 linhas · pausa ${PAUSA_MIN}min ═══`);
  console.log(`filtro: ${FILTRO.tipos} · tiers ${FILTRO.tiers} · R$${FILTRO.valorMinimo}-${FILTRO.valorMaximo} · Brevo`);

  let totalEnviados = 0;
  for (let fatia = 1; fatia <= FATIAS && totalEnviados < META; fatia++) {
    const t0 = new Date();
    console.log(`\n[${t0.toLocaleTimeString("pt-BR")}] ── FATIA ${fatia} ──`);

    // Resiliência: blip de internet/Neon não pode matar um run de 4h.
    // Até 3 tentativas por fatia com backoff (30s, 60s, 90s).
    let res: Awaited<ReturnType<typeof runProspeccaoEnvio>> | null = null;
    for (let tentativa = 1; tentativa <= 3; tentativa++) {
      try {
        res = await runProspeccaoEnvio(FILTRO);
        break;
      } catch (e: any) {
        console.error(`   ⚠ tentativa ${tentativa}/3 falhou: ${e.message?.slice(0, 120)}`);
        if (tentativa < 3) await sleep(tentativa * 30_000);
      }
    }
    if (!res) { console.error("⛔ fatia falhou 3× — abortando"); break; }
    totalEnviados += res.enviados ?? 0;
    console.log(`   enviados: ${res.enviados} · falhas: ${res.falhas} · optout: ${res.skippedOptOut} · inválidos: ${res.skippedInvalido} · dup: ${res.skippedDuplicados}`);
    console.log(`   ACUMULADO: ${totalEnviados}/${META}`);
    if (res.msg) console.log(`   ${res.msg}`);

    // Universo esgotado ou nada mais sai — encerra sem esperar
    if ((res.enviados ?? 0) === 0 && (res.totalPendente ?? 1) === 0) {
      console.log("   → sem pendências restantes — fim de linha");
      break;
    }
    if (totalEnviados >= META || fatia === FATIAS) break;

    // Pausa + circuit-breaker de bounce (com retry — blip de rede
    // não deve abortar a campanha, só adiar a checagem)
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
    if (complaints >= 1) { console.error("⛔ ABORT: 1+ complaint (spam report) — parando."); break; }
    if (bounced >= 1)    { console.error("⛔ ABORT: bounce detectado — política zero-bounce, parando."); break; }
  }

  console.log(`\n═══ FIM — ${totalEnviados} enviados via ${CAMPANHA} ═══`);
  await prisma.$disconnect();
}

main().catch((e) => { console.error("ERRO FATAL:", e); process.exit(1); });

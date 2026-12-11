/**
 * Loop: enrich CNPJs sem email (backlog 7d) → envio com re-probe SMTP → repete
 * até o alvo acumulado do dia. Zero bounce: verificarSmtp sempre ligado.
 * Uso: npx tsx pipeline/rodar-ate-300.ts 300
 */
import { config } from "dotenv";
config({ path: ".env.vercel-prod" });

// Workaround IPv6→IPv4: a máquina local resolve IPv6 pro pooler do Neon sem
// rota v6 (TCP falha). Conecta no IPv4 com options=endpoint (routing por
// endpoint id — mecanismo oficial Neon pra clientes sem SNI).
{
  const HOST = /ep-[a-z0-9-]+-pooler\.c-5\.us-east-1\.aws\.neon\.tech/
    .exec(process.env.DATABASE_URL ?? "")?.[0];
  if (HOST) {
    const EP = HOST.split(".")[0].replace("-pooler", "");
    for (const key of ["DATABASE_URL", "DIRECT_URL", "DATABASE_URL_UNPOOLED"]) {
      const u = process.env[key];
      if (u?.includes(HOST)) {
        const sep = u.includes("?") ? "&" : "?";
        process.env[key] =
          u.replace(HOST, "54.209.204.248") + `${sep}options=endpoint%3D${EP}`;
      }
    }
  }
}
import { prisma } from "@/lib/db";
import { enrichCnpj } from "@/lib/enrich-cnpj";
import { runProspeccaoEnvio } from "@/lib/prospeccao-envio";

const ALVO = parseInt(process.argv[2] ?? "300", 10);
const HOJE = new Date("2026-10-21T00:00:00Z");
const ENRICH_POR_RODADA = 150;

async function enviadosHoje() {
  return prisma.outreachSequence.count({ where: { sentAt: { gte: HOJE } } });
}

async function enrichRodada(): Promise<number> {
  const umaHoraAtras = new Date(Date.now() - 3600_000);
  const semEmail = await prisma.pncpContratoCache.findMany({
    where: {
      cnpjFornecedor: { not: null },
      emailFornecedor: null,
      dataPublicacao: { gte: new Date(Date.now() - 7 * 86400_000) },
      OR: [{ enrichedAt: null }, { enrichedAt: { lt: umaHoraAtras } }],
    },
    select: { cnpjFornecedor: true },
    distinct: ["cnpjFornecedor"],
    take: ENRICH_POR_RODADA,
  });
  let comEmail = 0;
  for (const r of semEmail) {
    const dados = await enrichCnpj(r.cnpjFornecedor!);
    const data: Record<string, unknown> = { enrichedAt: new Date() };
    if (dados?.email) { data.emailFornecedor = dados.email; comEmail++; }
    if (dados?.telefone) data.telefoneFornecedor = dados.telefone;
    if (dados?.cnaeDescricao) data.cnaeDescricaoFornecedor = dados.cnaeDescricao;
    await prisma.pncpContratoCache.updateMany({
      where: dados?.email
        ? { cnpjFornecedor: r.cnpjFornecedor! }
        : { cnpjFornecedor: r.cnpjFornecedor!, emailFornecedor: null },
      data,
    }).catch(() => {});
  }
  console.log(`[enrich] ${semEmail.length} tentados · ${comEmail} com email`);
  return comEmail;
}

(async () => {
  const base = await enviadosHoje();
  console.log(`Início: ${base} enviados · alvo ${ALVO}`);
  for (let rodada = 1; rodada <= 15; rodada++) {
    const falta = ALVO - (await enviadosHoje());
    if (falta <= 0) break;
    console.log(`\n═══ Rodada ${rodada} — faltam ${falta} ═══`);
    const novos = await enrichRodada();
    const r = await runProspeccaoEnvio({
      ignorarData: true, limite: falta, tiers: "A,B,C",
      provider: "brevo", verificarSmtp: true,
    });
    console.log(`[envio] +${r.enviados} (falhas ${r.falhas} · optout ${r.skippedOptOut} · dup ${r.skippedDuplicados} · inválido ${r.skippedInvalido})`);
    if (r.enviados === 0 && novos === 0) { console.log("Pool esgotado — sem novos emails nem envios."); break; }
  }
  console.log(`\n═══ Fim: ${await enviadosHoje()} enviados hoje ═══`);
  await prisma.$disconnect();
})().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });

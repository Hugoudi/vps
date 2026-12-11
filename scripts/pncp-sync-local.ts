/**
 * Sync PNCP local — atas, empenhos e homologações dos CNPJs cadastrados.
 *
 * Mesma lógica do cron /api/cron/pncp-sync (lib/pncp-sync.ts), mas roda na
 * máquina local: sem o limite de 300s da Vercel e com retry natural — se o
 * PNCP estiver instável, basta rodar de novo.
 *
 * Uso:
 *   npx tsx scripts/pncp-sync-local.ts            # todas as orgs ACTIVE/TRIAL com CNPJ
 *   npx tsx scripts/pncp-sync-local.ts 00000000000191   # um CNPJ específico
 *
 * Requer .env.local carregado (DATABASE_URL, RESEND_API_KEY, EMAIL_FROM).
 * Agendar no Windows: schtasks /create /tn "LiciteAgora PNCP Sync" /sc daily /st 06:00
 *   /tr "cmd /c cd C:\Liciteagora\liciteagora-master && npx tsx scripts\pncp-sync-local.ts"
 */

import { config } from "dotenv";
config({ path: ".env.local" });
config();

import { prisma } from "../lib/db";
import { syncAllOrgs, syncHomologacoes, syncAtas, syncEmpenhos } from "../lib/pncp-sync";

async function main() {
  const cnpjArg = process.argv[2]?.replace(/\D/g, "");
  const t0 = Date.now();
  console.log(`PNCP sync local | ${new Date().toLocaleString("pt-BR")}`);

  if (cnpjArg && cnpjArg.length === 14) {
    // Modo single-CNPJ: descobre a org dona do CNPJ e roda os 3 passos
    const company = await prisma.company.findFirst({
      where: { cnpj: { contains: cnpjArg }, isActive: true },
      select: { organizationId: true, name: true },
    });
    if (!company?.organizationId) {
      console.log(`CNPJ ${cnpjArg} não encontrado em nenhuma org ativa`);
      process.exit(1);
    }
    const user = await prisma.user.findFirst({
      where: { organizationId: company.organizationId, emailVerifiedAt: { not: null } },
      select: { email: true, name: true },
      orderBy: { createdAt: "asc" },
    });
    const email = user?.email;
    if (!email) {
      console.log("org sem usuário verificado com email");
      process.exit(1);
    }
    const nomeUser = user?.name ?? "Usuário";
    console.log(`org: ${company.organizationId} | empresa: ${company.name}`);
    const r1 = await syncHomologacoes(company.organizationId, cnpjArg, email, nomeUser);
    const r2 = await syncAtas(company.organizationId, cnpjArg, email, nomeUser);
    const r3 = await syncEmpenhos(company.organizationId, cnpjArg, email, nomeUser);
    console.log(`homologações: ${r1.criados} | atas: ${r2.criadas} | empenhos: ${r3.criados}`);
  } else {
    const log = await syncAllOrgs();
    for (const r of log) {
      if (r.error) {
        console.log(`  ${r.cnpj}: ERRO — ${r.error}`);
      } else {
        console.log(`  ${r.cnpj} (${r.empresa ?? "?"}): +${r.homologacoesCriadas} homol | +${r.atasCriadas} atas | +${r.empenhosCriados} empenhos`);
      }
    }
    const tot = log.reduce(
      (a, r) => ({
        h: a.h + (r.homologacoesCriadas ?? 0),
        at: a.at + (r.atasCriadas ?? 0),
        e: a.e + (r.empenhosCriados ?? 0),
      }),
      { h: 0, at: 0, e: 0 }
    );
    console.log(`\nTotal: ${log.length} empresas | ${tot.h} homologações | ${tot.at} atas | ${tot.e} empenhos`);
  }

  console.log(`fim em ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error("FALHOU:", e.message);
  await prisma.$disconnect();
  process.exit(1);
});

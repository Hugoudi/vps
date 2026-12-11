/**
 * Quem REALMENTE converteu — cruzar signups do funil com perfil do fornecedor.
 * Organization criada via signup de homologação tem cnpjForn/contexto no funil.
 */
require("dotenv").config({ path: ".env.local" });
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function main() {
  console.log("=== QUEM CONVERTEU vs QUEM MIRAMOS ===\n");

  // 1. Orgs criadas nos últimos 90 dias via funil (têm funnel events)
  const desde = new Date(Date.now() - 90 * 86400000);
  const orgs = await prisma.organization.findMany({
    where: { createdAt: { gte: desde } },
    select: { id: true, name: true, cnpj: true, createdAt: true, plan: true },
    orderBy: { createdAt: "desc" },
  });
  console.log(`Orgs criadas nos últimos 90 dias: ${orgs.length}`);

  // 2. Funnel events dessas orgs
  for (const org of orgs.slice(0, 30)) {
    const events = await prisma.funnelEvent.findMany({
      where: { organizationId: org.id },
      select: { event: true, data: true, createdAt: true },
      orderBy: { createdAt: "asc" },
      take: 12,
    });
    const evs = events.map(e => e.event).join(" → ");
    console.log(`\n  ${org.name ?? "(sem nome)"} | CNPJ ${org.cnpj ?? "?"} | plan=${org.plan} | ${org.createdAt.toISOString().slice(0,10)}`);
    console.log(`    eventos: ${evs || "nenhum"}`);
  }

  // 3. Cruzar CNPJs das orgs com o cache de homologações (porte/CNAE/segmento)
  console.log("\n\n=== PERFIL DOS QUE ASSINARAM (cruzado com cache PNCP) ===");
  const cnpjs = orgs.map(o => o.cnpj).filter(Boolean);
  if (cnpjs.length) {
    const perfis = await prisma.pncpContratoCache.findMany({
      where: { cnpjFornecedor: { in: cnpjs } },
      select: {
        cnpjFornecedor: true, nomeFornecedor: true, porteFornecedor: true,
        cnaeDescricaoFornecedor: true, segmento: true, valorGlobal: true, ufOrgao: true,
      },
    });
    const porCnpj = new Map();
    for (const p of perfis) {
      if (!porCnpj.has(p.cnpjFornecedor)) porCnpj.set(p.cnpjFornecedor, { n: 0, valor: 0, ...p });
      const g = porCnpj.get(p.cnpjFornecedor);
      g.n++; g.valor += p.valorGlobal ?? 0;
    }
    for (const [cnpj, p] of porCnpj) {
      console.log(`  ${(p.nomeFornecedor ?? "?").slice(0, 40).padEnd(40)} | ${p.porteFornecedor ?? "?"} | ${(p.cnaeDescricaoFornecedor ?? "?").slice(0, 50)} | ${p.n} contratos | R$${Math.round(p.valor).toLocaleString("pt-BR")} total`);
    }
    console.log(`\nOrgs com CNPJ: ${cnpjs.length} | encontradas no cache PNCP: ${porCnpj.size}`);
  }

  // 4. Status dos prospectos no CRM (outreach pipeline)
  console.log("\n=== PIPELINE DE PROSPEÇÃO (LicitanteProspecto) ===");
  const porStatus = await prisma.licitanteProspecto.groupBy({
    by: ["status"], _count: true,
  });
  for (const s of porStatus) console.log(`  ${s.status}: ${s._count}`);

  const porPorte = await prisma.licitanteProspecto.groupBy({
    by: ["porte"], _count: true, where: { porte: { not: null } },
  });
  console.log("\n  Por porte:");
  for (const p of porPorte.sort((a,b)=>b._count-a._count)) console.log(`    ${p.porte}: ${p._count}`);

  // 5. Convertidos — quem virou CONVERTIDO no CRM?
  const conv = await prisma.licitanteProspecto.findMany({
    where: { status: "CONVERTIDO" },
    select: { nome: true, cnpj: true, porte: true, cnaeDescricao: true, totalContratos: true, valorTotal: true, uf: true },
    take: 20,
  });
  console.log(`\n=== CONVERTIDOS NO CRM: ${conv.length} ===`);
  for (const c of conv) {
    console.log(`  ${(c.nome ?? "?").slice(0,42).padEnd(42)} | ${c.porte ?? "?"} | ${(c.cnaeDescricao ?? "?").slice(0,45)} | ${c.totalContratos ?? 0} contratos`);
  }

  await prisma.$disconnect();
}

main().catch(e => { console.error(e); process.exit(1); });

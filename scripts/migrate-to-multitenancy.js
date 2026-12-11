/**
 * migrate-to-multitenancy.js
 *
 * Executa a migração histórica para multi-tenancy:
 *  1. Cria a organização padrão (se não existir)
 *  2. Associa todos os Users sem org
 *  3. Associa todas as Companies sem org
 *  4. Associa todos os ImportJobs sem org
 *  5. Associa todos os Bids sem org
 *  6. Associa AppSettings sem org
 *  7. Associa ReportTemplates sem org
 *  8. Associa PromptConfigs sem org
 *  9. Associa ProductCatalog sem org
 * 10. Associa AuditLogs sem org
 *
 * Usage: node scripts/migrate-to-multitenancy.js
 * Opcionalmente: ORG_NAME="Minha Empresa" ORG_SLUG="minha-empresa" node scripts/migrate-to-multitenancy.js
 */

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const ORG_NAME = process.env.ORG_NAME || "Organização Padrão";
const ORG_SLUG = process.env.ORG_SLUG || "org-padrao";

async function main() {
  console.log("🚀 Iniciando migração para multi-tenancy...\n");

  // ── 1. Criar ou buscar organização padrão ────────────────────────────────
  let org = await prisma.organization.findUnique({ where: { slug: ORG_SLUG } });

  if (!org) {
    org = await prisma.organization.create({
      data: {
        name: ORG_NAME,
        slug: ORG_SLUG,
        plan: "FREE",
        status: "ACTIVE",
      },
    });
    console.log(`✅ Organização criada: "${org.name}" (id: ${org.id})`);
  } else {
    console.log(`ℹ️  Organização já existe: "${org.name}" (id: ${org.id})`);
  }

  const orgId = org.id;

  // ── 2. Users ─────────────────────────────────────────────────────────────
  const usersUpdated = await prisma.user.updateMany({
    where: { organizationId: null },
    data: { organizationId: orgId },
  });
  console.log(`👤 Users migrados: ${usersUpdated.count}`);

  // ── 3. Companies ─────────────────────────────────────────────────────────
  const companiesUpdated = await prisma.company.updateMany({
    where: { organizationId: null },
    data: { organizationId: orgId },
  });
  console.log(`🏢 Companies migradas: ${companiesUpdated.count}`);

  // ── 4. ImportJobs ────────────────────────────────────────────────────────
  const importJobsUpdated = await prisma.importJob.updateMany({
    where: { organizationId: null },
    data: { organizationId: orgId },
  });
  console.log(`📥 ImportJobs migrados: ${importJobsUpdated.count}`);

  // ── 5. Bids ──────────────────────────────────────────────────────────────
  const bidsUpdated = await prisma.bid.updateMany({
    where: { organizationId: null },
    data: { organizationId: orgId },
  });
  console.log(`📋 Bids migrados: ${bidsUpdated.count}`);

  // ── 6. AppSettings ───────────────────────────────────────────────────────
  const settingsUpdated = await prisma.appSettings.updateMany({
    where: { organizationId: null },
    data: { organizationId: orgId },
  });
  console.log(`⚙️  AppSettings migradas: ${settingsUpdated.count}`);

  // ── 7. ReportTemplates ───────────────────────────────────────────────────
  const templatesUpdated = await prisma.reportTemplate.updateMany({
    where: { organizationId: null },
    data: { organizationId: orgId },
  });
  console.log(`📄 ReportTemplates migrados: ${templatesUpdated.count}`);

  // ── 8. PromptConfigs ─────────────────────────────────────────────────────
  const promptsUpdated = await prisma.promptConfig.updateMany({
    where: { organizationId: null },
    data: { organizationId: orgId },
  });
  console.log(`🤖 PromptConfigs migradas: ${promptsUpdated.count}`);

  // ── 9. ProductCatalog ────────────────────────────────────────────────────
  const catalogUpdated = await prisma.productCatalog.updateMany({
    where: { organizationId: null },
    data: { organizationId: orgId },
  });
  console.log(`🛒 ProductCatalog migrado: ${catalogUpdated.count}`);

  // ── 10. AuditLogs ────────────────────────────────────────────────────────
  const auditUpdated = await prisma.auditLog.updateMany({
    where: { organizationId: null },
    data: { organizationId: orgId },
  });
  console.log(`📝 AuditLogs migrados: ${auditUpdated.count}`);

  console.log("\n✅ Migração concluída com sucesso!");
  console.log(`   Organização: "${org.name}"`);
  console.log(`   ID:          ${org.id}`);
  console.log(`   Slug:        ${org.slug}`);
  console.log("\n💡 Próximo passo: execute 'npx prisma db push' para aplicar o schema.");
}

main()
  .catch((e) => {
    console.error("❌ Erro na migração:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

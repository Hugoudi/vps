require("dotenv").config({ path: ".env.local" });
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function main() {
  const d30 = new Date(Date.now() - 30 * 86400000);

  const porTipo = await prisma.pncpContratoCache.groupBy({
    by: ["tipoContratoId", "tipoContratoNome"],
    where: { dataPublicacao: { gte: d30 } },
    _count: true,
  });
  porTipo.sort((a, b) => b._count - a._count);

  console.log("=== Homologações últimos 30 dias por tipo ===");
  let total = 0;
  for (const t of porTipo) total += t._count;
  for (const t of porTipo) {
    console.log(`  ${String(t._count).padStart(6)} (${Math.round(100 * t._count / total)}%)  tipo ${t.tipoContratoId ?? "?"} — ${t.tipoContratoNome ?? "(sem nome)"}`);
  }
  console.log(`  Total: ${total}`);

  // Quantos desses têm email disponível?
  const comEmail = await prisma.pncpContratoCache.count({
    where: {
      dataPublicacao: { gte: d30 },
      OR: [{ emailFornecedor: { not: null } }, { pdfEmailExtraido: { not: null } }],
    },
  });
  console.log(`\nCom email disponível: ${comEmail} (${Math.round(100 * comEmail / total)}%)`);

  await prisma.$disconnect();
}
main().catch(e => { console.error(e); process.exit(1); });

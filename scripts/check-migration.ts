import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const tables = await prisma.$queryRaw`
    SELECT table_name FROM information_schema.tables 
    WHERE table_name IN ('Contrato', 'ContratoAditivo', 'Impugnacao')
  `;
  console.log("Tables found:", JSON.stringify(tables, null, 2));

  const cols = await prisma.$queryRaw`
    SELECT column_name FROM information_schema.columns 
    WHERE table_name = 'MarketPrice' AND column_name IN ('cnpj', 'uf')
  `;
  console.log("MarketPrice columns:", JSON.stringify(cols, null, 2));

  const migration = await prisma.$queryRaw`
    SELECT migration_name, finished_at, rolled_back_at 
    FROM "_prisma_migrations" 
    WHERE migration_name = '20260729160000_add_contrato_impugnacao'
  `;
  console.log("Migration status:", JSON.stringify(migration, null, 2));
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });

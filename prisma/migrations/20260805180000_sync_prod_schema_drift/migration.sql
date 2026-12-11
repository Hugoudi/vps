-- Sincroniza o banco com o schema.prisma, eliminando o drift acumulado que o
-- `db push --accept-data-loss` do build tentava (e nunca conseguia) corrigir.
--
-- Contexto: duas migrations aplicadas em producao foram apagadas do repositorio
-- (20260628180000_add_payment_log_actions, 20260630220000_add_import_status_pncp_states),
-- e varias alteracoes chegaram ao banco apenas via `db push`, sem migration
-- correspondente. O resultado era um drift permanente entre schema e banco.
--
-- Todos os passos sao idempotentes: rodam sem efeito em bancos ja corretos.

-- A conversao timestamptz -> timestamp abaixo usa o TimeZone da sessao. Fixamos em
-- UTC para o resultado ser deterministico e coerente com o que o Prisma grava.
SET LOCAL TimeZone = 'UTC';

-- AlterEnum
ALTER TYPE "LogAction" ADD VALUE IF NOT EXISTS 'PAYMENT_REFUNDED';

-- AlterTable: colunas ausentes
ALTER TABLE "Bid"          ADD COLUMN IF NOT EXISTS "descontoMedio" DOUBLE PRECISION;
ALTER TABLE "Bid"          ADD COLUMN IF NOT EXISTS "nomeVencedor" TEXT;
ALTER TABLE "PcaMatch"     ADD COLUMN IF NOT EXISTS "uf" TEXT;
ALTER TABLE "PcaMatch"     ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "ProposalItem" ADD COLUMN IF NOT EXISTS "webPriceResults" JSONB;

-- AlterTable: coluna morta (0 valores preenchidos, sem referencia no codigo)
ALTER TABLE "User" DROP COLUMN IF EXISTS "phone";

-- AlterTable: alinha tipos de PncpContratoCache ao schema
ALTER TABLE "PncpContratoCache"
  ALTER COLUMN "pdfVigenciaInicio" SET DATA TYPE TEXT,
  ALTER COLUMN "pdfVigenciaFim"    SET DATA TYPE TEXT,
  ALTER COLUMN "pdfParsedAt"       SET DATA TYPE TIMESTAMP(3),
  ALTER COLUMN "itensFetchedAt"    SET DATA TYPE TIMESTAMP(3);

-- AlterTable: defaults ausentes (schema usa @default(now()) / @default(uuid()) / @default(""))
ALTER TABLE "AppSettings"              ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Ata"                      ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Bid"                      ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "BidMonitor"               ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "BlogPost"                 ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Certidao"                 ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Company"                  ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "ImportJob"                ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Licitacoes"               ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "LicitanteProspecto"       ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "ManusChat"                ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Organization"             ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "OrgaoSaude"               ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "PlatformFeatureFlags"     ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "PncpContractDetail"       ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "ProductCatalog"           ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "PromptConfig"             ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Proposal"                 ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "RadarOrgao"               ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "ReportTemplate"           ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "User"                     ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "monitor_capacity_config"  ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "GazetteNotification" ALTER COLUMN "id"     SET DEFAULT gen_random_uuid();
ALTER TABLE "GazetteNotification" ALTER COLUMN "trecho" SET DEFAULT '';
ALTER TABLE "PortalAlerta"        ALTER COLUMN "id"     SET DEFAULT gen_random_uuid();
ALTER TABLE "PortalScraperConfig" ALTER COLUMN "id"     SET DEFAULT gen_random_uuid();

-- CreateTable
CREATE TABLE IF NOT EXISTS "AtaAdesao" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ataId" TEXT NOT NULL,
    "status" "AdesaoStatus" NOT NULL DEFAULT 'PENDENTE',
    "orgaoAderente" TEXT NOT NULL,
    "cnpjAderente" TEXT,
    "municipio" TEXT,
    "uf" TEXT,
    "responsavel" TEXT,
    "telefone" TEXT,
    "email" TEXT,
    "dataSolicitacao" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dataAceite" TIMESTAMP(3),
    "dataEncerramento" TIMESTAMP(3),
    "numeroAutorizacao" TEXT,
    "observacao" TEXT,

    CONSTRAINT "AtaAdesao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AtaAdesaoItem" (
    "id" TEXT NOT NULL,
    "adesaoId" TEXT NOT NULL,
    "ataItemId" TEXT NOT NULL,
    "quantidadeSolicitada" DOUBLE PRECISION NOT NULL,
    "quantidadeAutorizada" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "valorUnitario" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "AtaAdesaoItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "EmailOptOut" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" TEXT,

    CONSTRAINT "EmailOptOut_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX        IF NOT EXISTS "AtaAdesao_ataId_idx"                    ON "AtaAdesao"("ataId");
CREATE INDEX        IF NOT EXISTS "AtaAdesao_status_idx"                   ON "AtaAdesao"("status");
CREATE INDEX        IF NOT EXISTS "AtaAdesaoItem_adesaoId_idx"             ON "AtaAdesaoItem"("adesaoId");
CREATE UNIQUE INDEX IF NOT EXISTS "EmailOptOut_email_key"                  ON "EmailOptOut"("email");
CREATE INDEX        IF NOT EXISTS "EmailOptOut_email_idx"                  ON "EmailOptOut"("email");
CREATE INDEX        IF NOT EXISTS "GazetteNotification_dataPublicacao_idx" ON "GazetteNotification"("dataPublicacao" DESC);
CREATE INDEX        IF NOT EXISTS "PcaMatch_organizationId_updatedAt_idx"  ON "PcaMatch"("organizationId", "updatedAt" DESC);
CREATE INDEX        IF NOT EXISTS "PcaMatch_organizationId_uf_createdAt_idx" ON "PcaMatch"("organizationId", "uf", "createdAt" DESC);

-- NAO criamos aqui o unique "PortalScraperConfig_baseUrl_key" que o schema.prisma declara.
-- Esse indice nunca existiu no banco, logo a restricao nunca foi aplicada, e hoje existem
-- ~592 baseUrl duplicados (licitanet: 5583 copias, novobbmnet: 5571). Criar o indice exige
-- (a) apagar dezenas de milhares de linhas e (b) corrigir o codigo que insere as duplicatas,
-- senao os inserts passariam a falhar. Ambas as decisoes ficam fora desta migration.

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AtaAdesao_ataId_fkey') THEN
    ALTER TABLE "AtaAdesao" ADD CONSTRAINT "AtaAdesao_ataId_fkey" FOREIGN KEY ("ataId") REFERENCES "Ata"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AtaAdesaoItem_adesaoId_fkey') THEN
    ALTER TABLE "AtaAdesaoItem" ADD CONSTRAINT "AtaAdesaoItem_adesaoId_fkey" FOREIGN KEY ("adesaoId") REFERENCES "AtaAdesao"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AtaAdesaoItem_ataItemId_fkey') THEN
    ALTER TABLE "AtaAdesaoItem" ADD CONSTRAINT "AtaAdesaoItem_ataItemId_fkey" FOREIGN KEY ("ataItemId") REFERENCES "AtaItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

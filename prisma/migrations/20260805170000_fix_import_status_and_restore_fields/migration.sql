-- Corrige o drift que travava `prisma db push` em producao.
--
-- 1) O enum ImportStatus em producao carrega os labels legados RUNNING/COMPLETED/FAILED
--    (adicionados por 20260630220000_add_import_status_pncp_states) que nao existem mais no
--    schema. Como ha linhas usando COMPLETED/FAILED, o `db push` abortava no primeiro passo
--    com: invalid input value for enum "ImportStatus_new": "COMPLETED" -- e nenhuma outra
--    alteracao de schema chegava a ser aplicada.
-- 2) urlPdf / cnpj / uf existiam no banco de producao mas foram perdidos do schema.prisma,
--    o que faria o `db push --accept-data-loss` dropar dados em uso pelo app.
-- 3) 20260729160000_add_contrato_impugnacao ficou parcialmente aplicada em producao
--    (as colunas de MarketPrice entraram, as tabelas nao) e bloqueava o migrate deploy com
--    P3009. Os objetos que faltaram sao recriados aqui de forma idempotente, para que aquela
--    migration possa ser marcada como applied sem reexecutar (preservando seu checksum).
--
-- Todos os passos sao idempotentes: rodam sem efeito em bancos que ja estao corretos.

-- AlterTable: restaura colunas que o schema.prisma havia perdido
ALTER TABLE "GazetteNotification" ADD COLUMN IF NOT EXISTS "urlPdf" TEXT;
ALTER TABLE "MarketPrice" ADD COLUMN IF NOT EXISTS "cnpj" TEXT;
ALTER TABLE "MarketPrice" ADD COLUMN IF NOT EXISTS "uf" TEXT;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MarketPrice_cnpj_idx" ON "MarketPrice"("cnpj");
CREATE INDEX IF NOT EXISTS "MarketPrice_uf_idx" ON "MarketPrice"("uf");
CREATE INDEX IF NOT EXISTS "MarketPrice_uf_ano_idx" ON "MarketPrice"("uf", "ano");

-- CreateEnum: objetos que faltaram na aplicacao parcial de 20260729160000
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ContratoStatus') THEN
    CREATE TYPE "ContratoStatus" AS ENUM ('VIGENTE', 'VENCIDO', 'RESCINDIDO', 'SUSPENSO');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'IndiceReajuste') THEN
    CREATE TYPE "IndiceReajuste" AS ENUM ('NENHUM', 'IPCA', 'IGP_M', 'INPC', 'IPC_FIPE', 'OUTRO');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AditivoTipo') THEN
    CREATE TYPE "AditivoTipo" AS ENUM ('PRORROGACAO_PRAZO', 'ACRESCIMO_VALOR', 'REDUCAO_VALOR', 'SUPRESSAO', 'ACRESSIMO_QUANTIDADE', 'ALTERACAO_CLAUSULA', 'OUTRO');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ImpugnacaoStatus') THEN
    CREATE TYPE "ImpugnacaoStatus" AS ENUM ('GERADA', 'ENVIADA', 'DEFERIDA', 'INDEFERIDA', 'ARQUIVADA');
  END IF;
END $$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "Contrato" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "organizationId" TEXT NOT NULL,
    "numero" TEXT,
    "objeto" TEXT NOT NULL,
    "orgao" TEXT NOT NULL,
    "companyId" TEXT,
    "bidId" TEXT,
    "valorInicial" DOUBLE PRECISION NOT NULL,
    "dataInicio" TIMESTAMP(3) NOT NULL,
    "dataFim" TIMESTAMP(3) NOT NULL,
    "indiceReajuste" "IndiceReajuste" NOT NULL DEFAULT 'NENHUM',
    "diasAviso" INTEGER[] DEFAULT ARRAY[30, 15, 7]::INTEGER[],
    "status" "ContratoStatus" NOT NULL DEFAULT 'VIGENTE',
    "observacao" TEXT,

    CONSTRAINT "Contrato_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ContratoAditivo" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "contratoId" TEXT NOT NULL,
    "numero" TEXT,
    "tipo" "AditivoTipo" NOT NULL,
    "dataAssinatura" TIMESTAMP(3) NOT NULL,
    "novaDataFim" TIMESTAMP(3),
    "acrescimoValor" DOUBLE PRECISION,
    "motivo" TEXT,
    "observacao" TEXT,

    CONSTRAINT "ContratoAditivo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Impugnacao" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "organizationId" TEXT NOT NULL,
    "licitacaoId" TEXT,
    "tituloEdital" TEXT,
    "orgao" TEXT,
    "numeroEdital" TEXT,
    "motivoUsuario" TEXT NOT NULL,
    "textoGerado" TEXT NOT NULL,
    "status" "ImpugnacaoStatus" NOT NULL DEFAULT 'GERADA',

    CONSTRAINT "Impugnacao_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Contrato_organizationId_idx" ON "Contrato"("organizationId");
CREATE INDEX IF NOT EXISTS "Contrato_status_idx" ON "Contrato"("status");
CREATE INDEX IF NOT EXISTS "Contrato_dataFim_idx" ON "Contrato"("dataFim");
CREATE INDEX IF NOT EXISTS "ContratoAditivo_contratoId_idx" ON "ContratoAditivo"("contratoId");
CREATE INDEX IF NOT EXISTS "Impugnacao_organizationId_idx" ON "Impugnacao"("organizationId");
CREATE INDEX IF NOT EXISTS "Impugnacao_status_idx" ON "Impugnacao"("status");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Contrato_organizationId_fkey') THEN
    ALTER TABLE "Contrato" ADD CONSTRAINT "Contrato_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Contrato_companyId_fkey') THEN
    ALTER TABLE "Contrato" ADD CONSTRAINT "Contrato_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ContratoAditivo_contratoId_fkey') THEN
    ALTER TABLE "ContratoAditivo" ADD CONSTRAINT "ContratoAditivo_contratoId_fkey" FOREIGN KEY ("contratoId") REFERENCES "Contrato"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Impugnacao_organizationId_fkey') THEN
    ALTER TABLE "Impugnacao" ADD CONSTRAINT "Impugnacao_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Remapeia os valores legados para os equivalentes do schema atual.
-- A comparacao usa ::text porque os labels podem nao existir no enum deste banco.
UPDATE "ImportJob" SET "status" = 'CONFIRMED' WHERE "status"::text = 'COMPLETED';
UPDATE "ImportJob" SET "status" = 'ERROR'     WHERE "status"::text = 'FAILED';
UPDATE "ImportJob" SET "status" = 'PARSED'    WHERE "status"::text = 'RUNNING';

-- AlterEnum: remove os labels legados (Postgres nao suporta DROP VALUE, exige recriar o tipo)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_enum e ON e.enumtypid = t.oid
    WHERE t.typname = 'ImportStatus'
      AND e.enumlabel IN ('RUNNING', 'COMPLETED', 'FAILED')
  ) THEN
    EXECUTE 'CREATE TYPE "ImportStatus_new" AS ENUM (''PENDING'', ''UPLOADED'', ''EXTRACTED'', ''PARSED'', ''CONFIRMED'', ''ERROR'')';
    EXECUTE 'ALTER TABLE "ImportJob" ALTER COLUMN "status" DROP DEFAULT';
    EXECUTE 'ALTER TABLE "ImportJob" ALTER COLUMN "status" TYPE "ImportStatus_new" USING ("status"::text::"ImportStatus_new")';
    EXECUTE 'ALTER TYPE "ImportStatus" RENAME TO "ImportStatus_old"';
    EXECUTE 'ALTER TYPE "ImportStatus_new" RENAME TO "ImportStatus"';
    EXECUTE 'DROP TYPE "ImportStatus_old"';
    EXECUTE 'ALTER TABLE "ImportJob" ALTER COLUMN "status" SET DEFAULT ''PENDING''';
  END IF;
END $$;

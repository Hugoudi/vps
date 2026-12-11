-- AlterTable
ALTER TABLE "GazetteNotification"
  ADD COLUMN "tipo" TEXT,
  ADD COLUMN "cnpj" TEXT,
  ADD COLUMN "dataEntidade" TIMESTAMP(3),
  ADD COLUMN "valorExtraido" DOUBLE PRECISION;

-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "AdesaoStatus" AS ENUM ('PENDENTE', 'ACEITA', 'RECUSADA', 'ENCERRADA');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- CreateTable: AtaAdesao
CREATE TABLE IF NOT EXISTS "AtaAdesao" (
    "id"                TEXT NOT NULL,
    "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ataId"             TEXT NOT NULL,
    "status"            "AdesaoStatus" NOT NULL DEFAULT 'PENDENTE',
    "orgaoAderente"     TEXT NOT NULL,
    "cnpjAderente"      TEXT,
    "municipio"         TEXT,
    "uf"                TEXT,
    "responsavel"       TEXT,
    "telefone"          TEXT,
    "email"             TEXT,
    "dataSolicitacao"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dataAceite"        TIMESTAMP(3),
    "dataEncerramento"  TIMESTAMP(3),
    "numeroAutorizacao" TEXT,
    "observacao"        TEXT,

    CONSTRAINT "AtaAdesao_pkey" PRIMARY KEY ("id")
);

-- CreateTable: AtaAdesaoItem
CREATE TABLE IF NOT EXISTS "AtaAdesaoItem" (
    "id"                    TEXT NOT NULL,
    "adesaoId"              TEXT NOT NULL,
    "ataItemId"             TEXT NOT NULL,
    "quantidadeSolicitada"  DOUBLE PRECISION NOT NULL,
    "quantidadeAutorizada"  DOUBLE PRECISION NOT NULL DEFAULT 0,
    "valorUnitario"         DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "AtaAdesaoItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AtaAdesao_ataId_idx"      ON "AtaAdesao"("ataId");
CREATE INDEX IF NOT EXISTS "AtaAdesao_status_idx"     ON "AtaAdesao"("status");
CREATE INDEX IF NOT EXISTS "AtaAdesaoItem_adesaoId_idx" ON "AtaAdesaoItem"("adesaoId");

-- AddForeignKey
ALTER TABLE "AtaAdesao"     ADD CONSTRAINT "AtaAdesao_ataId_fkey"        FOREIGN KEY ("ataId")     REFERENCES "Ata"("id")        ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AtaAdesaoItem" ADD CONSTRAINT "AtaAdesaoItem_adesaoId_fkey" FOREIGN KEY ("adesaoId") REFERENCES "AtaAdesao"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AtaAdesaoItem" ADD CONSTRAINT "AtaAdesaoItem_ataItemId_fkey" FOREIGN KEY ("ataItemId") REFERENCES "AtaItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

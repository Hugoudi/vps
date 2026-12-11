-- ─── PNCP Bid Tracking Migration ──────────────────────────────────────────────
-- Adiciona rastreamento automático de homologações, ATAs e empenhos via PNCP

-- 1. CNPJ e razão social da organização (para filtrar contratos no PNCP)
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "cnpj"       VARCHAR(18);
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "razaoSocial" VARCHAR(255);

-- 2. BidStatus enum
DO $$ BEGIN
  CREATE TYPE "BidStatus" AS ENUM (
    'EM_ANDAMENTO',
    'HOMOLOGADO',
    'ATA_PUBLICADA',
    'PERDIDO',
    'SUSPENSO'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 3. Campos PNCP no Bid
ALTER TABLE "Bid" ADD COLUMN IF NOT EXISTS "bidStatus"        "BidStatus";
ALTER TABLE "Bid" ADD COLUMN IF NOT EXISTS "pncpCompraKey"    VARCHAR(255);
ALTER TABLE "Bid" ADD COLUMN IF NOT EXISTS "pncpControle"     VARCHAR(255);
ALTER TABLE "Bid" ADD COLUMN IF NOT EXISTS "cnpjVencedor"     VARCHAR(18);
ALTER TABLE "Bid" ADD COLUMN IF NOT EXISTS "valorHomologado"  DOUBLE PRECISION;
ALTER TABLE "Bid" ADD COLUMN IF NOT EXISTS "dataHomologacao"  TIMESTAMP(3);
ALTER TABLE "Bid" ADD COLUMN IF NOT EXISTS "srp"              BOOLEAN;
ALTER TABLE "Bid" ADD COLUMN IF NOT EXISTS "itensHomologJson" JSONB;
ALTER TABLE "Bid" ADD COLUMN IF NOT EXISTS "pncpSyncedAt"     TIMESTAMP(3);

-- 4. ProposalStatus: adicionar HOMOLOGADA
DO $$ BEGIN
  ALTER TYPE "ProposalStatus" ADD VALUE IF NOT EXISTS 'HOMOLOGADA';
EXCEPTION WHEN others THEN NULL;
END $$;

-- 5. Campos PNCP na Ata (rastreio de empenhos)
ALTER TABLE "Ata" ADD COLUMN IF NOT EXISTS "pncpCompraKey"  VARCHAR(255);
ALTER TABLE "Ata" ADD COLUMN IF NOT EXISTS "pncpControle"   VARCHAR(255);
ALTER TABLE "Ata" ADD COLUMN IF NOT EXISTS "pncpSyncedAt"   TIMESTAMP(3);

-- 6. Índices para performance do sync
CREATE UNIQUE INDEX IF NOT EXISTS "Bid_organizationId_pncpCompraKey_key"
  ON "Bid"("organizationId", "pncpCompraKey")
  WHERE "pncpCompraKey" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "Bid_organizationId_bidStatus_idx"
  ON "Bid"("organizationId", "bidStatus");

CREATE INDEX IF NOT EXISTS "Ata_pncpCompraKey_idx"
  ON "Ata"("pncpCompraKey")
  WHERE "pncpCompraKey" IS NOT NULL;

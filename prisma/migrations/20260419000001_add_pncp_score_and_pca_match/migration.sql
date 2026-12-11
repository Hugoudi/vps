-- Migration: add_pncp_score_and_pca_match
-- 1) Adiciona colunas score e tags na tabela PncpNotification
-- 2) Cria tabela PcaMatch

-- 1) PncpNotification: score e tags
ALTER TABLE "PncpNotification" ADD COLUMN IF NOT EXISTS "score" INTEGER;
ALTER TABLE "PncpNotification" ADD COLUMN IF NOT EXISTS "tags"  TEXT[] NOT NULL DEFAULT '{}';

-- 2) PcaMatch
CREATE TABLE IF NOT EXISTS "PcaMatch" (
  "id"             TEXT NOT NULL,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "organizationId" TEXT NOT NULL,
  "orgaoCnpj"      TEXT NOT NULL,
  "orgaoNome"      TEXT NOT NULL,
  "sequencialPca"  INTEGER NOT NULL,
  "numeroItem"     INTEGER NOT NULL,
  "descricao"      TEXT NOT NULL,
  "valorTotal"     DOUBLE PRECISION NOT NULL,
  "categoriaItem"  TEXT,
  "dataDesejada"   TEXT,
  "matchedKeyword" TEXT NOT NULL,
  "pncpOrgaoUrl"   TEXT NOT NULL,
  CONSTRAINT "PcaMatch_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "PcaMatch"
  ADD CONSTRAINT "PcaMatch_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS "PcaMatch_organizationId_orgaoCnpj_sequencialPca_numeroItem_key"
  ON "PcaMatch"("organizationId", "orgaoCnpj", "sequencialPca", "numeroItem");

CREATE INDEX IF NOT EXISTS "PcaMatch_organizationId_idx"
  ON "PcaMatch"("organizationId");

CREATE INDEX IF NOT EXISTS "PcaMatch_organizationId_createdAt_idx"
  ON "PcaMatch"("organizationId", "createdAt" DESC);

-- Migration: GazetteNotification (Querido Diario)
CREATE TABLE IF NOT EXISTS "GazetteNotification" (
  "id"              TEXT NOT NULL,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "organizationId"  TEXT NOT NULL,
  "keyword"         TEXT NOT NULL,
  "gazetteId"       TEXT NOT NULL,
  "municipio"       TEXT NOT NULL,
  "uf"              TEXT,
  "dataPublicacao"  TIMESTAMP(3) NOT NULL,
  "edicao"          TEXT,
  "urlTexto"        TEXT NOT NULL,
  "urlPdf"          TEXT,
  "trecho"          TEXT NOT NULL,
  "valorEstimado"   DOUBLE PRECISION,
  "numeroProcesso"  TEXT,
  "isRead"          BOOLEAN NOT NULL DEFAULT false,

  CONSTRAINT "GazetteNotification_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "GazetteNotification_orgId_gazetteId_keyword_key"
  ON "GazetteNotification"("organizationId", "gazetteId", "keyword");

CREATE INDEX IF NOT EXISTS "GazetteNotification_organizationId_idx"
  ON "GazetteNotification"("organizationId");

CREATE INDEX IF NOT EXISTS "GazetteNotification_organizationId_isRead_idx"
  ON "GazetteNotification"("organizationId", "isRead");

CREATE INDEX IF NOT EXISTS "GazetteNotification_createdAt_idx"
  ON "GazetteNotification"("createdAt" DESC);

ALTER TABLE "GazetteNotification"
  ADD CONSTRAINT "GazetteNotification_organizationId_fkey"
  FOREIGN KEY ("organizationId")
  REFERENCES "Organization"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

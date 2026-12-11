-- Migration: add_portal_scraper
-- Cria tabelas PortalScraperConfig, PortalAlerta e enum PortalPlataforma

-- 1) Enum PortalPlataforma
DO $$ BEGIN
  CREATE TYPE "PortalPlataforma" AS ENUM (
    'BLL',
    'LICITANET',
    'BETHA',
    'BBMNET',
    'COMPRASNET_SP',
    'TCE_PR',
    'TCE_RS',
    'PORTAL_COMPRAS',
    'OUTROS'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 2) PortalScraperConfig
CREATE TABLE IF NOT EXISTS "PortalScraperConfig" (
  "id"            TEXT NOT NULL,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "plataforma"    "PortalPlataforma" NOT NULL,
  "nome"          TEXT NOT NULL,
  "municipio"     TEXT,
  "uf"            TEXT,
  "baseUrl"       TEXT NOT NULL,
  "isActive"      BOOLEAN NOT NULL DEFAULT true,
  "lastScrapedAt" TIMESTAMP(3),
  "lastError"     TEXT,
  CONSTRAINT "PortalScraperConfig_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PortalScraperConfig_plataforma_idx" ON "PortalScraperConfig"("plataforma");
CREATE INDEX IF NOT EXISTS "PortalScraperConfig_isActive_idx"   ON "PortalScraperConfig"("isActive");
CREATE INDEX IF NOT EXISTS "PortalScraperConfig_uf_idx"         ON "PortalScraperConfig"("uf");

-- 3) PortalAlerta
CREATE TABLE IF NOT EXISTS "PortalAlerta" (
  "id"                       TEXT NOT NULL,
  "createdAt"                TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "portalId"                 TEXT NOT NULL,
  "portalExternalId"         TEXT NOT NULL,
  "organizationId"           TEXT NOT NULL,
  "keyword"                  TEXT NOT NULL,
  "orgaoNome"                TEXT NOT NULL,
  "objeto"                   TEXT NOT NULL,
  "modalidade"               TEXT,
  "valorEstimado"            DOUBLE PRECISION,
  "dataPublicacao"           TIMESTAMP(3),
  "dataEncerramentoProposta" TIMESTAMP(3),
  "urlEdital"                TEXT,
  "urlPortal"                TEXT NOT NULL,
  "isRead"                   BOOLEAN NOT NULL DEFAULT false,
  "isImported"               BOOLEAN NOT NULL DEFAULT false,
  "score"                    INTEGER,
  "tags"                     TEXT[] NOT NULL DEFAULT '{}',
  CONSTRAINT "PortalAlerta_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "PortalAlerta"
  ADD CONSTRAINT "PortalAlerta_portalId_fkey"
  FOREIGN KEY ("portalId") REFERENCES "PortalScraperConfig"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PortalAlerta"
  ADD CONSTRAINT "PortalAlerta_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS "PortalAlerta_organizationId_portalId_portalExternalId_key"
  ON "PortalAlerta"("organizationId", "portalId", "portalExternalId");

CREATE INDEX IF NOT EXISTS "PortalAlerta_organizationId_idx"         ON "PortalAlerta"("organizationId");
CREATE INDEX IF NOT EXISTS "PortalAlerta_organizationId_isRead_idx"  ON "PortalAlerta"("organizationId", "isRead");
CREATE INDEX IF NOT EXISTS "PortalAlerta_portalId_idx"               ON "PortalAlerta"("portalId");
CREATE INDEX IF NOT EXISTS "PortalAlerta_createdAt_idx"              ON "PortalAlerta"("createdAt" DESC);

-- CreateEnum (idempotent)
DO $$ BEGIN
  CREATE TYPE "OutreachStatus" AS ENUM ('NOVO', 'CONTATADO', 'INTERESSADO', 'NEGOCIANDO', 'CONVERTIDO', 'DESCARTADO');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- CreateTable
CREATE TABLE "LicitanteProspecto" (
    "id"             TEXT NOT NULL,
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"      TIMESTAMP(3) NOT NULL,
    "organizationId" TEXT NOT NULL,
    "cnpj"           TEXT NOT NULL,
    "nome"           TEXT,
    "nomeFantasia"   TEXT,
    "uf"             TEXT,
    "municipio"      TEXT,
    "cep"            TEXT,
    "endereco"       TEXT,
    "email"          TEXT,
    "telefone"       TEXT,
    "site"           TEXT,
    "cnae"           TEXT,
    "cnaeDescricao"  TEXT,
    "porte"          TEXT,
    "capitalSocial"  DOUBLE PRECISION,
    "dataAbertura"   TEXT,
    "simplesNacional" BOOLEAN,
    "socios"         JSONB,
    "totalContratos" INTEGER,
    "valorTotal"     DOUBLE PRECISION,
    "ultimoContrato" TEXT,
    "ufsAtuacao"     TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status"         "OutreachStatus" NOT NULL DEFAULT 'NOVO',
    "tags"           TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes"          TEXT,
    "contatadoEm"    TIMESTAMP(3),
    "responsavel"    TEXT,
    "enrichedAt"     TIMESTAMP(3),
    "source"         TEXT DEFAULT 'pncp',
    "isActive"       BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "LicitanteProspecto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LicitanteProspecto_cnpj_organizationId_key" ON "LicitanteProspecto"("cnpj", "organizationId");
CREATE INDEX "LicitanteProspecto_organizationId_idx" ON "LicitanteProspecto"("organizationId");
CREATE INDEX "LicitanteProspecto_organizationId_status_idx" ON "LicitanteProspecto"("organizationId", "status");
CREATE INDEX "LicitanteProspecto_organizationId_uf_idx" ON "LicitanteProspecto"("organizationId", "uf");
CREATE INDEX "LicitanteProspecto_cnpj_idx" ON "LicitanteProspecto"("cnpj");
CREATE INDEX "LicitanteProspecto_createdAt_idx" ON "LicitanteProspecto"("createdAt" DESC);

-- AddForeignKey
ALTER TABLE "LicitanteProspecto" ADD CONSTRAINT "LicitanteProspecto_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

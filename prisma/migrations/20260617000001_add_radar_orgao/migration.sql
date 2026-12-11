-- Add RadarOrgao table for persistent radar data
CREATE TABLE "RadarOrgao" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "orgaoNome" TEXT NOT NULL,
    "keyword" TEXT NOT NULL,
    "cnpjOrgao" TEXT,
    "ocorrencias" INTEGER NOT NULL DEFAULT 1,
    "intervaloDias" INTEGER NOT NULL DEFAULT 0,
    "proximaEstimada" TIMESTAMP(3),
    "valorTotalAccumulado" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lastUrl" TEXT,
    "lastDataPub" TIMESTAMP(3),
    "fonteDados" TEXT NOT NULL DEFAULT 'PNCP',

    CONSTRAINT "RadarOrgao_pkey" PRIMARY KEY ("id")
);

-- Unique constraint: one org + keyword = one entry
CREATE UNIQUE INDEX "RadarOrgao_orgaoNome_keyword_key" ON "RadarOrgao"("orgaoNome", "keyword");

-- Indexes for fast queries
CREATE INDEX "RadarOrgao_orgaoNome_idx" ON "RadarOrgao"("orgaoNome");
CREATE INDEX "RadarOrgao_keyword_idx" ON "RadarOrgao"("keyword");
CREATE INDEX "RadarOrgao_proximaEstimada_idx" ON "RadarOrgao"("proximaEstimada");
CREATE INDEX "RadarOrgao_updatedAt_idx" ON "RadarOrgao"("updatedAt" DESC);

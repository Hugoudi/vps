-- Add esfera column to RadarOrgao
ALTER TABLE "RadarOrgao" ADD COLUMN "esfera" TEXT NOT NULL DEFAULT 'nao_classificado';

CREATE INDEX "RadarOrgao_esfera_idx" ON "RadarOrgao"("esfera");

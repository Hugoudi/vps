-- Drop esfera column, add uf column
ALTER TABLE "RadarOrgao" DROP COLUMN IF EXISTS "esfera";
ALTER TABLE "RadarOrgao" ADD COLUMN "uf" TEXT;

-- Recreate indexes
DROP INDEX IF EXISTS "RadarOrgao_esfera_idx";
CREATE INDEX "RadarOrgao_uf_idx" ON "RadarOrgao"("uf");

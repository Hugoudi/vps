-- AlterTable: logo da empresa (data URL base64) + posição na proposta impressa
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "logoData" TEXT;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "logoPosicao" TEXT DEFAULT 'topo-esquerda';

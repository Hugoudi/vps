-- AlterTable (idempotente: usa IF NOT EXISTS para evitar erro se a coluna já existir)
ALTER TABLE "PncpNotification" ADD COLUMN IF NOT EXISTS "modalidade" TEXT;
ALTER TABLE "PncpNotification" ADD COLUMN IF NOT EXISTS "cidade" TEXT;

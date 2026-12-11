-- AlterTable: add checklistHabilitacao column to Licitacoes if not exists
ALTER TABLE "Licitacoes" ADD COLUMN IF NOT EXISTS "checklistHabilitacao" JSONB;

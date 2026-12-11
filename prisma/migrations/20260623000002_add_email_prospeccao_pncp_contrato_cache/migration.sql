-- AlterTable: adiciona controle de envio de prospecção por email
ALTER TABLE "PncpContratoCache"
  ADD COLUMN IF NOT EXISTS "emailProspeccaoEnviadoEm" TIMESTAMP(3);

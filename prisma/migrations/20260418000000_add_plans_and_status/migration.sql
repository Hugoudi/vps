-- Migration: add_plans_and_status
-- Adiciona novos valores ao enum OrgPlan e cria OrgStatus + colunas na Organization
-- NOTA: ALTER TYPE ADD VALUE não pode rodar dentro de transação no PG < 12
-- Esta migration é aplicada via prisma db execute (sem transaction wrapper)

-- 1) Adicionar novos valores ao enum OrgPlan (IF NOT EXISTS — idempotente)
ALTER TYPE "OrgPlan" ADD VALUE IF NOT EXISTS 'MONITOR';
ALTER TYPE "OrgPlan" ADD VALUE IF NOT EXISTS 'LICITANTE';
ALTER TYPE "OrgPlan" ADD VALUE IF NOT EXISTS 'EQUIPE';
ALTER TYPE "OrgPlan" ADD VALUE IF NOT EXISTS 'AGENCIA';

-- 2) Criar enum OrgStatus se não existir
DO $$ BEGIN
  CREATE TYPE "OrgStatus" AS ENUM ('TRIAL', 'ACTIVE', 'SUSPENDED', 'CANCELLED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 3) Adicionar colunas novas à Organization (IF NOT EXISTS — idempotente)
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "status"      "OrgStatus" NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "trialEndsAt" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "maxUsers"    INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "maxBids"     INTEGER NOT NULL DEFAULT 10;

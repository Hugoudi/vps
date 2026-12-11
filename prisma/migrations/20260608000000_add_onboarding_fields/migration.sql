-- Migration: Add onboarding fields to Organization for homologation page tracking
-- Created: 2026-06-08

-- Add columns for tracking which orgao/uf brought the user via homologation page
ALTER TABLE "Organization"
  ADD COLUMN IF NOT EXISTS "onboardingOrgao" TEXT,
  ADD COLUMN IF NOT EXISTS "onboardingUf"    TEXT;

-- Create index for faster lookups by onboarding orgao
CREATE INDEX IF NOT EXISTS "Organization_onboardingOrgao_idx"
  ON "Organization"("onboardingOrgao");

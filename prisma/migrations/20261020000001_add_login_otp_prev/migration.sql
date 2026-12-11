-- Slot extra para o magic link anterior: um email novo não invalida o CTA do anterior.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "loginOtpPrev"          TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "loginOtpPrevExpiresAt" TIMESTAMP(3);

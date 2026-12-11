-- AlterTable: adiciona campos de billing Stripe na tabela Organization
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "stripeCustomerId"     TEXT UNIQUE;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "stripeSubscriptionId" TEXT UNIQUE;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "stripePriceId"        TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "currentPeriodEnd"     TIMESTAMP(3);

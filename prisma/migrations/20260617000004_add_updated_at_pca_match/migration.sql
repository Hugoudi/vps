-- Add updatedAt column to PcaMatch
ALTER TABLE "PcaMatch" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Update existing rows to have updatedAt = createdAt
UPDATE "PcaMatch" SET "updatedAt" = "createdAt";

-- Add index for cache lookups
CREATE INDEX "PcaMatch_organizationId_updatedAt_idx" ON "PcaMatch"("organizationId", "updatedAt" DESC);

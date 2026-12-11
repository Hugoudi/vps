-- Add index on dataPublicacao DESC for proper ordering by publication date
CREATE INDEX IF NOT EXISTS "PncpNotification_dataPublicacao_idx" ON "PncpNotification"("dataPublicacao" DESC);

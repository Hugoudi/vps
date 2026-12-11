-- Adiciona updatedAt em PncpNotification para que registros re-encontrados
-- pelo scan subam ao topo da lista.

ALTER TABLE "PncpNotification"
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Trigger para manter updatedAt atualizado automaticamente
CREATE OR REPLACE FUNCTION update_pncp_notification_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW."updatedAt" = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_pncp_notification_updated_at ON "PncpNotification";
CREATE TRIGGER trigger_pncp_notification_updated_at
  BEFORE UPDATE ON "PncpNotification"
  FOR EACH ROW
  EXECUTE FUNCTION update_pncp_notification_updated_at();

-- Índice para ordenação rápida
CREATE INDEX IF NOT EXISTS "PncpNotification_updatedAt_idx"
  ON "PncpNotification"("updatedAt" DESC);

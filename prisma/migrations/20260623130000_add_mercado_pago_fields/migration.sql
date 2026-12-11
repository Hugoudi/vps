-- AlterTable: adiciona campos do Mercado Pago na Organization
ALTER TABLE "Organization"
  ADD COLUMN IF NOT EXISTS "mpCustomerId"  TEXT,
  ADD COLUMN IF NOT EXISTS "mpSubscriptionId" TEXT,
  ADD COLUMN IF NOT EXISTS "mpPaymentId"   TEXT,
  ADD COLUMN IF NOT EXISTS "mpInvoiceUrl"  TEXT,
  ADD COLUMN IF NOT EXISTS "mpCardTokenId" TEXT;

-- Cria índice único para mpCustomerId
CREATE UNIQUE INDEX IF NOT EXISTS "Organization_mpCustomerId_key" ON "Organization"("mpCustomerId");

-- CreateTable: log de webhooks do Mercado Pago
CREATE TABLE IF NOT EXISTS "MercadoPagoWebhookLog" (
  "id"            TEXT NOT NULL,
  "receivedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "mpEventId"     TEXT,
  "eventType"     TEXT NOT NULL,
  "status"        TEXT NOT NULL,
  "orgId"         TEXT,
  "paymentId"     TEXT,
  "subscriptionId" TEXT,
  "customerId"    TEXT,
  "payload"       JSONB NOT NULL,
  "errorMessage"  TEXT,

  CONSTRAINT "MercadoPagoWebhookLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "MercadoPagoWebhookLog_receivedAt_idx" ON "MercadoPagoWebhookLog"("receivedAt" DESC);
CREATE INDEX IF NOT EXISTS "MercadoPagoWebhookLog_eventType_idx"  ON "MercadoPagoWebhookLog"("eventType");
CREATE INDEX IF NOT EXISTS "MercadoPagoWebhookLog_orgId_idx"      ON "MercadoPagoWebhookLog"("orgId");
CREATE INDEX IF NOT EXISTS "MercadoPagoWebhookLog_paymentId_idx"  ON "MercadoPagoWebhookLog"("paymentId");
CREATE INDEX IF NOT EXISTS "MercadoPagoWebhookLog_subscriptionId_idx" ON "MercadoPagoWebhookLog"("subscriptionId");

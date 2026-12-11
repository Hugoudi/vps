-- Migration: add_monitor_messages_push
-- Chat completo do monitor (mobile) + inscrições Web Push.
-- Execute com: node node_modules\prisma\build\index.js migrate dev --name add_monitor_messages_push

-- BidMonitorMessage: uma linha por mensagem do chat do pregão.
-- externalId é a chave de deduplicação por monitor (hash estável do conteúdo).
CREATE TABLE "BidMonitorMessage" (
    "id"         TEXT NOT NULL,
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "monitorId"  TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "sender"     TEXT NOT NULL DEFAULT '',
    "text"       TEXT NOT NULL,
    "sentAt"     TIMESTAMP(3),
    CONSTRAINT "BidMonitorMessage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BidMonitorMessage_monitorId_externalId_key"
    ON "BidMonitorMessage"("monitorId", "externalId");
CREATE INDEX "BidMonitorMessage_monitorId_createdAt_idx"
    ON "BidMonitorMessage"("monitorId", "createdAt" DESC);

ALTER TABLE "BidMonitorMessage" ADD CONSTRAINT "BidMonitorMessage_monitorId_fkey"
    FOREIGN KEY ("monitorId") REFERENCES "BidMonitor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- PushSubscription: um endpoint Web Push por dispositivo/navegador do usuário.
CREATE TABLE "PushSubscription" (
    "id"        TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "userId"    TEXT NOT NULL,
    "endpoint"  TEXT NOT NULL,
    "p256dh"    TEXT NOT NULL,
    "auth"      TEXT NOT NULL,
    "userAgent" TEXT,
    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");
CREATE INDEX "PushSubscription_userId_idx" ON "PushSubscription"("userId");

ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

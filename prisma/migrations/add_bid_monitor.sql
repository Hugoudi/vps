-- Migration: add_bid_monitor
-- Execute com: node node_modules\prisma\build\index.js migrate dev --name add_bid_monitor

-- Enums
CREATE TYPE "MonitorPlatform" AS ENUM ('LICITANET', 'BLL', 'COMPRASNET', 'COMPRAS_PUBLICAS', 'BEC_SP', 'LICITAR_DIGITAL', 'OUTRO');
CREATE TYPE "MonitorStatus" AS ENUM ('ONLINE', 'OFFLINE', 'UNKNOWN');
CREATE TYPE "MonitorEventType" AS ENUM ('NEW_MESSAGES', 'SESSION_ENDED', 'KEYWORD_ALERT', 'POLL_ERROR');

-- BidMonitor
CREATE TABLE "BidMonitor" (
    "id"              TEXT NOT NULL,
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL,
    "organizationId"  TEXT NOT NULL,
    "label"           TEXT NOT NULL,
    "platform"        "MonitorPlatform" NOT NULL,
    "sessionUrl"      TEXT NOT NULL,
    "sessionId"       TEXT,
    "alertKeywords"   TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive"        BOOLEAN NOT NULL DEFAULT true,
    "intervalSeconds" INTEGER NOT NULL DEFAULT 60,
    "lastPolledAt"    TIMESTAMP(3),
    "lastHash"        TEXT,
    "lastStatus"      "MonitorStatus" NOT NULL DEFAULT 'UNKNOWN',
    "lastMessageAt"   TIMESTAMP(3),
    CONSTRAINT "BidMonitor_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BidMonitor_organizationId_idx" ON "BidMonitor"("organizationId");
CREATE INDEX "BidMonitor_organizationId_isActive_idx" ON "BidMonitor"("organizationId", "isActive");
CREATE INDEX "BidMonitor_lastPolledAt_idx" ON "BidMonitor"("lastPolledAt");

ALTER TABLE "BidMonitor" ADD CONSTRAINT "BidMonitor_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- BidMonitorEvent
CREATE TABLE "BidMonitorEvent" (
    "id"        TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "monitorId" TEXT NOT NULL,
    "eventType" "MonitorEventType" NOT NULL,
    "messages"  JSONB,
    "keywords"  TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rawHtml"   TEXT,
    CONSTRAINT "BidMonitorEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BidMonitorEvent_monitorId_idx" ON "BidMonitorEvent"("monitorId");
CREATE INDEX "BidMonitorEvent_monitorId_createdAt_idx" ON "BidMonitorEvent"("monitorId", "createdAt" DESC);

ALTER TABLE "BidMonitorEvent" ADD CONSTRAINT "BidMonitorEvent_monitorId_fkey"
    FOREIGN KEY ("monitorId") REFERENCES "BidMonitor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- MonitorCapacityLog
CREATE TABLE "MonitorCapacityLog" (
    "id"               TEXT NOT NULL,
    "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "totalMonitors"    INTEGER NOT NULL,
    "uniqueUrls"       INTEGER NOT NULL,
    "newEvents"        INTEGER NOT NULL,
    "alertsSent"       INTEGER NOT NULL,
    "errorCount"       INTEGER NOT NULL,
    "avgResponseMs"    INTEGER NOT NULL,
    "maxResponseMs"    INTEGER NOT NULL,
    "batchSize"        INTEGER NOT NULL,
    "capacityPct"      INTEGER NOT NULL,
    "alertDispatched"  BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "MonitorCapacityLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "MonitorCapacityLog_createdAt_idx" ON "MonitorCapacityLog"("createdAt" DESC);

-- MonitorCapacityConfig
CREATE TABLE "monitor_capacity_config" (
    "id"                TEXT NOT NULL,
    "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"         TIMESTAMP(3) NOT NULL,
    "warnThreshold"     INTEGER NOT NULL DEFAULT 500,
    "criticalThreshold" INTEGER NOT NULL DEFAULT 1000,
    "maxBatchSize"      INTEGER NOT NULL DEFAULT 20,
    "maxConcurrency"    INTEGER NOT NULL DEFAULT 5,
    "alertEmails"       TEXT[] DEFAULT ARRAY[]::TEXT[],
    CONSTRAINT "monitor_capacity_config_pkey" PRIMARY KEY ("id")
);

-- Seed: configuração inicial (singleton)
INSERT INTO "monitor_capacity_config" ("id", "updatedAt", "warnThreshold", "criticalThreshold", "maxBatchSize", "maxConcurrency", "alertEmails")
VALUES ('default', CURRENT_TIMESTAMP, 500, 1000, 20, 5, ARRAY[]::TEXT[]);

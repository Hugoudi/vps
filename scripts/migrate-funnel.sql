-- Migration: FunnelEvent + Campaign
-- Aplicar no banco de produção via Neon console ou psql

-- Campaign
CREATE TABLE IF NOT EXISTS "Campaign" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "name" TEXT NOT NULL,
    "source" TEXT,
    "medium" TEXT,
    "utmCampaign" TEXT,
    "utmSource" TEXT,
    "utmContent" TEXT,
    "emailsSent" INTEGER NOT NULL DEFAULT 0,
    "emailsOpened" INTEGER NOT NULL DEFAULT 0,
    "emailsClicked" INTEGER NOT NULL DEFAULT 0,
    "signups" INTEGER NOT NULL DEFAULT 0,
    "conversions" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Campaign_createdAt_idx" ON "Campaign"("createdAt" DESC);

-- FunnelEvent
CREATE TABLE IF NOT EXISTS "FunnelEvent" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stage" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "organizationId" TEXT,
    "userId" TEXT,
    "email" TEXT,
    "sessionId" TEXT,
    "campaignId" TEXT,
    "source" TEXT,
    "medium" TEXT,
    "utmCampaign" TEXT,
    "utmContent" TEXT,
    "data" JSONB,
    CONSTRAINT "FunnelEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "FunnelEvent_createdAt_idx" ON "FunnelEvent"("createdAt" DESC);
CREATE INDEX IF NOT EXISTS "FunnelEvent_organizationId_createdAt_idx" ON "FunnelEvent"("organizationId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "FunnelEvent_email_createdAt_idx" ON "FunnelEvent"("email", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "FunnelEvent_event_createdAt_idx" ON "FunnelEvent"("event", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "FunnelEvent_stage_createdAt_idx" ON "FunnelEvent"("stage", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "FunnelEvent_campaignId_idx" ON "FunnelEvent"("campaignId");
CREATE INDEX IF NOT EXISTS "FunnelEvent_sessionId_idx" ON "FunnelEvent"("sessionId");

-- Foreign keys
ALTER TABLE "FunnelEvent" ADD CONSTRAINT "FunnelEvent_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL;
ALTER TABLE "FunnelEvent" ADD CONSTRAINT "FunnelEvent_campaignId_fkey"
    FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL;

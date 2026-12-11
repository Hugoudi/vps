-- Migration: add SignupToken table
-- Tokens de pré-cadastro para links de email sem dados pessoais na URL

CREATE TABLE "SignupToken" (
    "id"        TEXT NOT NULL,
    "token"     TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt"    TIMESTAMP(3),
    "data"      JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SignupToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SignupToken_token_key" ON "SignupToken"("token");
CREATE INDEX "SignupToken_token_idx"     ON "SignupToken"("token");
CREATE INDEX "SignupToken_expiresAt_idx" ON "SignupToken"("expiresAt");

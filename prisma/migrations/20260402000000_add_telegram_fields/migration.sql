-- AlterTable: adiciona campos de integração Telegram na tabela User
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "telegramChatId"          TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "telegramLinkToken"       TEXT UNIQUE;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "telegramLinkExpiresAt"   TIMESTAMP(3);

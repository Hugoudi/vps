-- AlterTable: adiciona número de WhatsApp do usuário
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "whatsappNumber" TEXT;

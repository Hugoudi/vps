-- AlterTable: adiciona token de autenticação da extensão Chrome na tabela User
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "extensionApiToken" TEXT UNIQUE;

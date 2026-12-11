-- Add googleId column for Google OAuth
ALTER TABLE "User" ADD COLUMN "googleId" TEXT UNIQUE;

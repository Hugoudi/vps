-- AddColumn: loginOtp e loginOtpExpiresAt
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "loginOtp"          TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "loginOtpExpiresAt" TIMESTAMP(3);

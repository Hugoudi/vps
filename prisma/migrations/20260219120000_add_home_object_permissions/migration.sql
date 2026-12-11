ALTER TABLE "User"
  ADD COLUMN "canViewHomeBids" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "canViewHomeAtas" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "canViewHomeProposals" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "canViewHomeCommitments" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "canViewHomeExpiredAtas" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "canViewHomeExpiringSoonAtas" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "canViewHomePinnedReports" BOOLEAN NOT NULL DEFAULT true;

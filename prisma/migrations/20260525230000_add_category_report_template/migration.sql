-- Add category and isDefault columns to ReportTemplate
ALTER TABLE "ReportTemplate" ADD COLUMN IF NOT EXISTS "category" VARCHAR(255) NOT NULL DEFAULT 'report';
ALTER TABLE "ReportTemplate" ADD COLUMN IF NOT EXISTS "isDefault" BOOLEAN NOT NULL DEFAULT false;

-- Create indexes
CREATE INDEX IF NOT EXISTS "ReportTemplate_category_idx" ON "ReportTemplate"("category");
CREATE INDEX IF NOT EXISTS "ReportTemplate_category_isActive_idx" ON "ReportTemplate"("category", "isActive");
CREATE INDEX IF NOT EXISTS "ReportTemplate_category_isDefault_idx" ON "ReportTemplate"("category", "isDefault");

-- Adiciona indices em organizationId para models que nao tinham
-- Usa CREATE INDEX CONCURRENTLY para nao bloquear a tabela em producao
-- Nota: CONCURRENTLY nao pode rodar dentro de transacao, mas o Prisma migrate
-- roda cada migration em sua propria transacao. Se falhar, remova CONCURRENTLY.

CREATE INDEX IF NOT EXISTS "AppSettings_organizationId_idx" ON "AppSettings"("organizationId");
CREATE INDEX IF NOT EXISTS "Company_organizationId_idx" ON "Company"("organizationId");
CREATE INDEX IF NOT EXISTS "MarketPrice_organizationId_idx" ON "MarketPrice"("organizationId");
CREATE INDEX IF NOT EXISTS "ProductCatalog_organizationId_idx" ON "ProductCatalog"("organizationId");
CREATE INDEX IF NOT EXISTS "PromptConfig_organizationId_idx" ON "PromptConfig"("organizationId");
CREATE INDEX IF NOT EXISTS "ReportTemplate_organizationId_idx" ON "ReportTemplate"("organizationId");
CREATE INDEX IF NOT EXISTS "Session_organizationId_idx" ON "Session"("organizationId");

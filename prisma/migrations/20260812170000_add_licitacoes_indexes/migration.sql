-- Adiciona índices na tabela Licitacoes para acelerar queries comuns
-- orderBy createdAt desc (getBidsList) + filtros por orgao/numeroProcesso/ano

CREATE INDEX IF NOT EXISTS "Licitacoes_createdAt_idx" ON "Licitacoes"("createdAt" DESC);

CREATE INDEX IF NOT EXISTS "Licitacoes_orgao_idx" ON "Licitacoes"("orgao");

CREATE INDEX IF NOT EXISTS "Licitacoes_numeroProcesso_idx" ON "Licitacoes"("numeroProcesso");

CREATE INDEX IF NOT EXISTS "Licitacoes_ano_idx" ON "Licitacoes"("ano");

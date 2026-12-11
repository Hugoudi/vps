-- Migration: Adicionar campos de atas e empenhos no catálogo
-- Data: 2026-08-13

-- Adicionar campo 'tipo' (LICITACAO, ATA, EMPENHO, CONTRATO)
ALTER TABLE "LicitacaoCatalog"
  ADD COLUMN IF NOT EXISTS "tipo" TEXT NOT NULL DEFAULT 'LICITACAO';

-- Campos específicos de atas e empenhos
ALTER TABLE "LicitacaoCatalog"
  ADD COLUMN IF NOT EXISTS "fornecedorNome" TEXT;
ALTER TABLE "LicitacaoCatalog"
  ADD COLUMN IF NOT EXISTS "fornecedorCnpj" TEXT;
ALTER TABLE "LicitacaoCatalog"
  ADD COLUMN IF NOT EXISTS "numeroContrato" TEXT;
ALTER TABLE "LicitacaoCatalog"
  ADD COLUMN IF NOT EXISTS "dataVigenciaInicio" TIMESTAMP(3);
ALTER TABLE "LicitacaoCatalog"
  ADD COLUMN IF NOT EXISTS "dataVigenciaFim" TIMESTAMP(3);

-- Índices para os novos campos
CREATE INDEX IF NOT EXISTS "LicitacaoCatalog_tipo_idx" ON "LicitacaoCatalog"("tipo");
CREATE INDEX IF NOT EXISTS "LicitacaoCatalog_fornecedorCnpj_idx" ON "LicitacaoCatalog"("fornecedorCnpj");
CREATE INDEX IF NOT EXISTS "LicitacaoCatalog_numeroContrato_idx" ON "LicitacaoCatalog"("numeroContrato");
CREATE INDEX IF NOT EXISTS "LicitacaoCatalog_tipo_uf_idx" ON "LicitacaoCatalog"("tipo", "uf");
CREATE INDEX IF NOT EXISTS "LicitacaoCatalog_tipo_situacao_idx" ON "LicitacaoCatalog"("tipo", "situacao");

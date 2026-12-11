-- Migração: normalizar organizações com plano legado 'PRO' para 'PROFESSIONAL'.
-- Deve ser aplicada em uma transação separada após adicionar 'PRO' ao enum.
UPDATE "Organization" SET plan = 'PROFESSIONAL' WHERE plan = 'PRO';

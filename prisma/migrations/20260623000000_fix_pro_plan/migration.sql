-- Migração: adicionar valor legado 'PRO' ao enum OrgPlan.
-- O UPDATE de normalização ficará em uma migration separada porque o PostgreSQL
-- exige que novos valores de enum sejam committed antes de serem usados.
ALTER TYPE "OrgPlan" ADD VALUE 'PRO';

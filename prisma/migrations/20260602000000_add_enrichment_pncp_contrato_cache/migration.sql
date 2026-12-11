-- AlterTable: adiciona campos de enriquecimento ReceitaWS ao PncpContratoCache
ALTER TABLE "PncpContratoCache"
  ADD COLUMN IF NOT EXISTS "emailFornecedor"         TEXT,
  ADD COLUMN IF NOT EXISTS "telefoneFornecedor"       TEXT,
  ADD COLUMN IF NOT EXISTS "nomeFantasiaFornecedor"   TEXT,
  ADD COLUMN IF NOT EXISTS "porteFornecedor"          TEXT,
  ADD COLUMN IF NOT EXISTS "cnaeFornecedor"           TEXT,
  ADD COLUMN IF NOT EXISTS "cnaeDescricaoFornecedor"  TEXT,
  ADD COLUMN IF NOT EXISTS "enrichedAt"               TIMESTAMP(3);

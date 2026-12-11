-- AlterTable: adiciona colunas faltantes ao PncpContratoCache
ALTER TABLE "PncpContratoCache"
  ADD COLUMN IF NOT EXISTS "pdfTipoDocumento"         TEXT,
  ADD COLUMN IF NOT EXISTS "pdfEmailExtraido"         TEXT,
  ADD COLUMN IF NOT EXISTS "pdfNumeroDocumento"       TEXT,
  ADD COLUMN IF NOT EXISTS "pdfVigenciaInicio"        TEXT,
  ADD COLUMN IF NOT EXISTS "pdfVigenciaFim"           TEXT,
  ADD COLUMN IF NOT EXISTS "pdfParsedAt"              TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "itensCompra"              JSONB,
  ADD COLUMN IF NOT EXISTS "totalItensCompra"         INTEGER,
  ADD COLUMN IF NOT EXISTS "itensFetchedAt"           TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "segmento"                 TEXT,
  ADD COLUMN IF NOT EXISTS "categoriaObjeto"          TEXT,
  ADD COLUMN IF NOT EXISTS "faixaValor"               TEXT,
  ADD COLUMN IF NOT EXISTS "modalidade"               TEXT;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PncpContratoCache_modalidade_idx"
  ON "PncpContratoCache"("modalidade");
CREATE INDEX IF NOT EXISTS "PncpContratoCache_segmento_idx"
  ON "PncpContratoCache"("segmento");
CREATE INDEX IF NOT EXISTS "PncpContratoCache_faixaValor_idx"
  ON "PncpContratoCache"("faixaValor");
CREATE INDEX IF NOT EXISTS "PncpContratoCache_dataPublicacao_segmento_idx"
  ON "PncpContratoCache"("dataPublicacao", "segmento");
CREATE INDEX IF NOT EXISTS "PncpContratoCache_ufOrgao_segmento_idx"
  ON "PncpContratoCache"("ufOrgao", "segmento");

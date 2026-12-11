-- Tabela de cache global de contratos PNCP
-- Populada pelo cron diário /api/cron/pncp-contratos-cache
-- Permite prospecção sem chamar a API do PNCP a cada request

CREATE TABLE IF NOT EXISTS "PncpContratoCache" (
  "id"                       TEXT         NOT NULL,
  "createdAt"                TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "numeroControlePNCP"       TEXT         NOT NULL,
  "dataPublicacao"           TIMESTAMP(3) NOT NULL,
  "tipoContratoId"           INTEGER,
  "tipoContratoNome"         TEXT,
  "cnpjFornecedor"           TEXT,
  "nomeFornecedor"           TEXT,
  "cnpjOrgao"                TEXT,
  "nomeOrgao"                TEXT,
  "ufOrgao"                  TEXT,
  "municipioOrgao"           TEXT,
  "objeto"                   TEXT,
  "valorGlobal"              DOUBLE PRECISION,
  "dataVigenciaInicio"       TIMESTAMP(3),
  "dataVigenciaFim"          TIMESTAMP(3),
  "numeroContratoEmpenho"    TEXT,
  "numeroControlePncpCompra" TEXT,
  "processo"                 TEXT,
  "urlContrato"              TEXT,
  "payload"                  JSONB,

  CONSTRAINT "PncpContratoCache_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PncpContratoCache_numeroControlePNCP_key"
  ON "PncpContratoCache"("numeroControlePNCP");

CREATE INDEX IF NOT EXISTS "PncpContratoCache_dataPublicacao_idx"
  ON "PncpContratoCache"("dataPublicacao");

CREATE INDEX IF NOT EXISTS "PncpContratoCache_cnpjFornecedor_idx"
  ON "PncpContratoCache"("cnpjFornecedor");

CREATE INDEX IF NOT EXISTS "PncpContratoCache_ufOrgao_idx"
  ON "PncpContratoCache"("ufOrgao");

CREATE INDEX IF NOT EXISTS "PncpContratoCache_tipoContratoId_idx"
  ON "PncpContratoCache"("tipoContratoId");

CREATE INDEX IF NOT EXISTS "PncpContratoCache_dataPublicacao_ufOrgao_idx"
  ON "PncpContratoCache"("dataPublicacao", "ufOrgao");

CREATE INDEX IF NOT EXISTS "PncpContratoCache_dataPublicacao_tipoContratoId_idx"
  ON "PncpContratoCache"("dataPublicacao", "tipoContratoId");

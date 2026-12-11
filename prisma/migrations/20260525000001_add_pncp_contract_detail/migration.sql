-- CreateTable: PncpContractDetail
-- Cache persistente de contratos do PNCP para Inteligência de Mercado

CREATE TABLE IF NOT EXISTS "PncpContractDetail" (
    "id"             TEXT NOT NULL,
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"      TIMESTAMP(3) NOT NULL,
    "numeroControle" TEXT NOT NULL,
    "cnpjFornecedor" TEXT,
    "nomeFornecedor" TEXT,
    "valor"          DOUBLE PRECISION,
    "dataAssinatura" TEXT,
    "objeto"         TEXT,
    "modalidade"     TEXT,
    "cnpjOrgao"      TEXT,
    "nomeOrgao"      TEXT,
    "uf"             TEXT,

    CONSTRAINT "PncpContractDetail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "PncpContractDetail_numeroControle_key"
    ON "PncpContractDetail"("numeroControle");

CREATE INDEX IF NOT EXISTS "PncpContractDetail_cnpjFornecedor_idx"
    ON "PncpContractDetail"("cnpjFornecedor");

CREATE INDEX IF NOT EXISTS "PncpContractDetail_cnpjOrgao_idx"
    ON "PncpContractDetail"("cnpjOrgao");

CREATE INDEX IF NOT EXISTS "PncpContractDetail_uf_idx"
    ON "PncpContractDetail"("uf");

CREATE INDEX IF NOT EXISTS "PncpContractDetail_dataAssinatura_idx"
    ON "PncpContractDetail"("dataAssinatura");

CREATE INDEX IF NOT EXISTS "PncpContractDetail_createdAt_idx"
    ON "PncpContractDetail"("createdAt");

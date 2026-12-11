-- CreateTable
CREATE TABLE "LicitacaoCatalog" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "externalId" TEXT NOT NULL,
    "fonte" TEXT NOT NULL,
    "fonteUrl" TEXT,
    "dedupHash" TEXT NOT NULL,
    "orgaoNome" TEXT NOT NULL,
    "orgaoCnpj" TEXT,
    "uf" TEXT,
    "municipio" TEXT,
    "numeroEdital" TEXT,
    "numeroProcesso" TEXT,
    "objeto" TEXT NOT NULL,
    "modalidade" TEXT,
    "valorEstimado" DOUBLE PRECISION,
    "dataPublicacao" TIMESTAMP(3),
    "dataEncerramentoProposta" TIMESTAMP(3),
    "dataAbertura" TIMESTAMP(3),
    "urlEdital" TEXT,
    "urlPortal" TEXT,
    "situacao" TEXT,
    "itens" JSONB,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "scoreRelevancia" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "coletaCount" INTEGER NOT NULL DEFAULT 1,
    "searchVector" tsvector,

    CONSTRAINT "LicitacaoCatalog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LicitacaoCatalog_dedupHash_key" ON "LicitacaoCatalog"("dedupHash");

-- CreateIndex
CREATE INDEX "LicitacaoCatalog_fonte_idx" ON "LicitacaoCatalog"("fonte");

-- CreateIndex
CREATE INDEX "LicitacaoCatalog_uf_idx" ON "LicitacaoCatalog"("uf");

-- CreateIndex
CREATE INDEX "LicitacaoCatalog_orgaoNome_idx" ON "LicitacaoCatalog"("orgaoNome");

-- CreateIndex
CREATE INDEX "LicitacaoCatalog_situacao_idx" ON "LicitacaoCatalog"("situacao");

-- CreateIndex
CREATE INDEX "LicitacaoCatalog_dataPublicacao_idx" ON "LicitacaoCatalog"("dataPublicacao" DESC);

-- CreateIndex
CREATE INDEX "LicitacaoCatalog_dataEncerramentoProposta_idx" ON "LicitacaoCatalog"("dataEncerramentoProposta");

-- CreateIndex
CREATE INDEX "LicitacaoCatalog_valorEstimado_idx" ON "LicitacaoCatalog"("valorEstimado");

-- CreateIndex
CREATE INDEX "LicitacaoCatalog_lastSeenAt_idx" ON "LicitacaoCatalog"("lastSeenAt" DESC);

-- CreateIndex
CREATE INDEX "LicitacaoCatalog_fonte_situacao_idx" ON "LicitacaoCatalog"("fonte", "situacao");

-- CreateIndex
CREATE INDEX "LicitacaoCatalog_uf_dataEncerramentoProposta_idx" ON "LicitacaoCatalog"("uf", "dataEncerramentoProposta");

-- CreateIndex (FTS)
CREATE INDEX "LicitacaoCatalog_searchVector_idx" ON "LicitacaoCatalog" USING GIN ("searchVector");

-- Trigger para atualizar searchVector automaticamente
CREATE OR REPLACE FUNCTION update_licitacao_catalog_searchvector()
RETURNS TRIGGER AS $$
BEGIN
    NEW."searchVector" :=
        setweight(to_tsvector('portuguese', coalesce(NEW."orgaoNome", '')), 'A') ||
        setweight(to_tsvector('portuguese', coalesce(NEW."objeto", '')), 'B') ||
        setweight(to_tsvector('portuguese', coalesce(NEW."modalidade", '')), 'C') ||
        setweight(to_tsvector('portuguese', coalesce(NEW."numeroEdital", '')), 'D');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_licitacao_catalog_searchvector
    BEFORE INSERT OR UPDATE ON "LicitacaoCatalog"
    FOR EACH ROW
    EXECUTE FUNCTION update_licitacao_catalog_searchvector();

-- CreateTable
CREATE TABLE "MarketPrice" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "valorUnitario" DOUBLE PRECISION NOT NULL,
    "quantidade" DOUBLE PRECISION,
    "unidade" TEXT,
    "orgao" TEXT,
    "ano" INTEGER,
    "organizationId" TEXT,
    "refId" TEXT,
    CONSTRAINT "MarketPrice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MarketPrice_descricao_idx" ON "MarketPrice"("descricao");

-- CreateIndex
CREATE INDEX "MarketPrice_orgao_idx" ON "MarketPrice"("orgao");

-- CreateIndex
CREATE INDEX "MarketPrice_createdAt_idx" ON "MarketPrice"("createdAt" DESC);

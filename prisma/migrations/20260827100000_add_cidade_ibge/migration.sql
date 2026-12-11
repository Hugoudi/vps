-- CreateTable
CREATE TABLE IF NOT EXISTS "Cidade" (
    "id" TEXT NOT NULL,
    "codigoIbge" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "uf" TEXT NOT NULL,
    "capital" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Cidade_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Cidade_codigoIbge_key" ON "Cidade"("codigoIbge");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Cidade_uf_idx" ON "Cidade"("uf");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Cidade_nome_idx" ON "Cidade"("nome");

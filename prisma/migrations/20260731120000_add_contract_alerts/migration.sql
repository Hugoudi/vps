-- CreateTable
CREATE TABLE "ContractAlert" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "organizationId" TEXT NOT NULL,
    "contratoCacheId" TEXT NOT NULL,
    "numeroControlePNCP" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "emailSent" BOOLEAN NOT NULL DEFAULT false,
    "emailSentAt" TIMESTAMP(3),

    CONSTRAINT "ContractAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ContractAlert_organizationId_numeroControlePNCP_tipo_key" ON "ContractAlert"("organizationId", "numeroControlePNCP", "tipo");

-- CreateIndex
CREATE INDEX "ContractAlert_organizationId_emailSent_idx" ON "ContractAlert"("organizationId", "emailSent");

-- CreateIndex
CREATE INDEX "ContractAlert_createdAt_idx" ON "ContractAlert"("createdAt" DESC);

-- AddForeignKey
ALTER TABLE "ContractAlert" ADD CONSTRAINT "ContractAlert_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

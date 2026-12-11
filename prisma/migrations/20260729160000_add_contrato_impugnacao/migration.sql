-- AlterTable: Add cnpj and uf to MarketPrice
ALTER TABLE "MarketPrice" ADD COLUMN "cnpj" TEXT;
ALTER TABLE "MarketPrice" ADD COLUMN "uf" TEXT;

-- CreateIndex
CREATE INDEX "MarketPrice_cnpj_idx" ON "MarketPrice"("cnpj");

-- CreateEnum
CREATE TYPE "ContratoStatus" AS ENUM ('VIGENTE', 'VENCIDO', 'RESCINDIDO', 'SUSPENSO');

-- CreateEnum
CREATE TYPE "IndiceReajuste" AS ENUM ('NENHUM', 'IPCA', 'IGP_M', 'INPC', 'IPC_FIPE', 'OUTRO');

-- CreateEnum
CREATE TYPE "AditivoTipo" AS ENUM ('PRORROGACAO_PRAZO', 'ACRESCIMO_VALOR', 'REDUCAO_VALOR', 'SUPRESSAO', 'ACRESSIMO_QUANTIDADE', 'ALTERACAO_CLAUSULA', 'OUTRO');

-- CreateEnum
CREATE TYPE "ImpugnacaoStatus" AS ENUM ('GERADA', 'ENVIADA', 'DEFERIDA', 'INDEFERIDA', 'ARQUIVADA');

-- CreateTable
CREATE TABLE "Contrato" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "organizationId" TEXT NOT NULL,
    "numero" TEXT,
    "objeto" TEXT NOT NULL,
    "orgao" TEXT NOT NULL,
    "companyId" TEXT,
    "bidId" TEXT,
    "valorInicial" DOUBLE PRECISION NOT NULL,
    "dataInicio" TIMESTAMP(3) NOT NULL,
    "dataFim" TIMESTAMP(3) NOT NULL,
    "indiceReajuste" "IndiceReajuste" NOT NULL DEFAULT 'NENHUM',
    "diasAviso" INTEGER[] DEFAULT ARRAY[30, 15, 7]::INTEGER[],
    "status" "ContratoStatus" NOT NULL DEFAULT 'VIGENTE',
    "observacao" TEXT,

    CONSTRAINT "Contrato_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContratoAditivo" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "contratoId" TEXT NOT NULL,
    "numero" TEXT,
    "tipo" "AditivoTipo" NOT NULL,
    "dataAssinatura" TIMESTAMP(3) NOT NULL,
    "novaDataFim" TIMESTAMP(3),
    "acrescimoValor" DOUBLE PRECISION,
    "motivo" TEXT,
    "observacao" TEXT,

    CONSTRAINT "ContratoAditivo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Impugnacao" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "organizationId" TEXT NOT NULL,
    "licitacaoId" TEXT,
    "tituloEdital" TEXT,
    "orgao" TEXT,
    "numeroEdital" TEXT,
    "motivoUsuario" TEXT NOT NULL,
    "textoGerado" TEXT NOT NULL,
    "status" "ImpugnacaoStatus" NOT NULL DEFAULT 'GERADA',

    CONSTRAINT "Impugnacao_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "Contrato" ADD CONSTRAINT "Contrato_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contrato" ADD CONSTRAINT "Contrato_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContratoAditivo" ADD CONSTRAINT "ContratoAditivo_contratoId_fkey" FOREIGN KEY ("contratoId") REFERENCES "Contrato"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Impugnacao" ADD CONSTRAINT "Impugnacao_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "Contrato_organizationId_idx" ON "Contrato"("organizationId");

-- CreateIndex
CREATE INDEX "Contrato_status_idx" ON "Contrato"("status");

-- CreateIndex
CREATE INDEX "Contrato_dataFim_idx" ON "Contrato"("dataFim");

-- CreateIndex
CREATE INDEX "ContratoAditivo_contratoId_idx" ON "ContratoAditivo"("contratoId");

-- CreateIndex
CREATE INDEX "Impugnacao_organizationId_idx" ON "Impugnacao"("organizationId");

-- CreateIndex
CREATE INDEX "Impugnacao_status_idx" ON "Impugnacao"("status");

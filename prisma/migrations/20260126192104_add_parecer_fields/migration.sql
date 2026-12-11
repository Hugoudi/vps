-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('PENDING', 'UPLOADED', 'EXTRACTED', 'PARSED', 'CONFIRMED', 'ERROR');

-- CreateEnum
CREATE TYPE "ProposalStatus" AS ENUM ('EM_PREPARACAO', 'ENVIADA', 'VENCIDA', 'NAO_VENCIDA', 'GERADO');

-- CreateEnum
CREATE TYPE "SuggestionStatus" AS ENUM ('READY', 'NO_MATCH');

-- CreateEnum
CREATE TYPE "AtaStatus" AS ENUM ('ATIVA', 'VENCIDA');

-- CreateEnum
CREATE TYPE "AlertType" AS ENUM ('VENCIMENTO', 'VENCIDA');

-- CreateEnum
CREATE TYPE "LogAction" AS ENUM ('BID_CREATED', 'BID_UPDATED', 'BID_DELETED', 'PROPOSAL_CREATED', 'PROPOSAL_UPDATED', 'PROPOSAL_DELETED', 'ATA_CREATED', 'ATA_UPDATED', 'ATA_DELETED', 'COMMITMENT_CREATED', 'COMMITMENT_UPDATED', 'COMMITMENT_DELETED', 'USER_LOGIN', 'USER_LOGOUT', 'USER_CREATED', 'USER_UPDATED', 'USER_DELETED', 'CONFIG_UPDATED', 'IMPORT_STARTED', 'IMPORT_COMPLETED', 'IMPORT_FAILED', 'OTHER');

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'GERENTE', 'USUARIO', 'VISUALIZADOR');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'USUARIO',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "canViewBids" BOOLEAN NOT NULL DEFAULT true,
    "canCreateBids" BOOLEAN NOT NULL DEFAULT false,
    "canEditBids" BOOLEAN NOT NULL DEFAULT false,
    "canDeleteBids" BOOLEAN NOT NULL DEFAULT false,
    "canViewProposals" BOOLEAN NOT NULL DEFAULT true,
    "canCreateProposals" BOOLEAN NOT NULL DEFAULT false,
    "canEditProposals" BOOLEAN NOT NULL DEFAULT false,
    "canDeleteProposals" BOOLEAN NOT NULL DEFAULT false,
    "canViewAtas" BOOLEAN NOT NULL DEFAULT true,
    "canCreateAtas" BOOLEAN NOT NULL DEFAULT false,
    "canEditAtas" BOOLEAN NOT NULL DEFAULT false,
    "canDeleteAtas" BOOLEAN NOT NULL DEFAULT false,
    "canViewCommitments" BOOLEAN NOT NULL DEFAULT true,
    "canCreateCommitments" BOOLEAN NOT NULL DEFAULT false,
    "canEditCommitments" BOOLEAN NOT NULL DEFAULT false,
    "canDeleteCommitments" BOOLEAN NOT NULL DEFAULT false,
    "canAccessConfig" BOOLEAN NOT NULL DEFAULT false,
    "canManageUsers" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Company" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "name" TEXT NOT NULL,
    "cnpj" TEXT,
    "endereco" TEXT,
    "numero" TEXT,
    "bairro" TEXT,
    "cidade" TEXT,
    "cep" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromptConfig" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "systemPrompt" TEXT NOT NULL,
    "userPromptTemplate" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PromptConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppSettings" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportTemplate" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "entityType" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "format" TEXT NOT NULL DEFAULT 'html',
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ReportTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportJob" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'PENDING',
    "orgao" TEXT,
    "numeroProcesso" TEXT,
    "numeroEdital" TEXT,
    "ano" INTEGER,
    "log" JSONB,
    "dedupMerged" BOOLEAN NOT NULL DEFAULT false,
    "bidId" TEXT,
    "companyId" TEXT,

    CONSTRAINT "ImportJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FileAsset" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "importJobId" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "textExtracted" TEXT,
    "extractionLog" JSONB,

    CONSTRAINT "FileAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bid" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "orgao" TEXT NOT NULL,
    "numeroProcesso" TEXT,
    "numeroEdital" TEXT,
    "ano" INTEGER,
    "title" TEXT,
    "description" TEXT,
    "openDate" TIMESTAMP(3),
    "closeDate" TIMESTAMP(3),
    "companyId" TEXT,

    CONSTRAINT "Bid_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BidItem" (
    "id" TEXT NOT NULL,
    "bidId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit" TEXT,
    "referencePrice" DOUBLE PRECISION,

    CONSTRAINT "BidItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Licitacoes" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "importJobId" TEXT NOT NULL,
    "bidId" TEXT,
    "cabecalho" JSONB,
    "parecerCompleto" TEXT,
    "resumoExecutivo" TEXT,
    "pontosCriticos" TEXT,
    "estruturaProposta" TEXT,
    "documentosHabilitacao" TEXT,
    "cronograma" TEXT,
    "analiseJuridica" TEXT,
    "estrategiaRecomendada" TEXT,
    "bloco1_identificacao" TEXT,
    "bloco2_objeto" TEXT,
    "bloco3_habilitacao_juridica" TEXT,
    "bloco4_qualificacao_economica" TEXT,
    "bloco5_qualificacao_tecnica" TEXT,
    "bloco6_sancoes" TEXT,
    "bloco7_pagamento" TEXT,
    "bloco8_alertas" TEXT,
    "resumoCompleto" TEXT,
    "itensExtraidos" JSONB,
    "dadosEstruturados" JSONB,

    CONSTRAINT "Licitacoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductCatalog" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "name" TEXT NOT NULL,
    "brand" TEXT,
    "model" TEXT,
    "description" TEXT,
    "specifications" JSONB,
    "certifications" JSONB,

    CONSTRAINT "ProductCatalog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Proposal" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "bidId" TEXT NOT NULL,
    "status" "ProposalStatus" NOT NULL DEFAULT 'EM_PREPARACAO',

    CONSTRAINT "Proposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProposalItem" (
    "id" TEXT NOT NULL,
    "proposalId" TEXT NOT NULL,
    "bidItemId" TEXT NOT NULL,
    "price" DOUBLE PRECISION,
    "iaSuggestion" JSONB,
    "suggestedProductId" TEXT,
    "suggestionStatus" "SuggestionStatus" NOT NULL DEFAULT 'NO_MATCH',
    "codigoItem" TEXT,
    "descricaoItem" TEXT,
    "lanceAuto" DOUBLE PRECISION,
    "link" TEXT,
    "loteItem" TEXT,
    "marca" TEXT,
    "modelo" TEXT,
    "quantidadeItem" DOUBLE PRECISION,
    "valorCotacao" DOUBLE PRECISION,
    "valorIntervaloMinimo" DOUBLE PRECISION,
    "valorOrcado" DOUBLE PRECISION,
    "valorTotal" DOUBLE PRECISION,
    "valorUnitario" DOUBLE PRECISION,
    "vlrUnitMinimo" DOUBLE PRECISION,

    CONSTRAINT "ProposalItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ata" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "status" "AtaStatus" NOT NULL DEFAULT 'ATIVA',
    "proposalId" TEXT NOT NULL,
    "dataInicio" TIMESTAMP(3) NOT NULL,
    "dataFim" TIMESTAMP(3) NOT NULL,
    "diasAviso" INTEGER[] DEFAULT ARRAY[60, 30, 15, 7]::INTEGER[],

    CONSTRAINT "Ata_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AtaItem" (
    "id" TEXT NOT NULL,
    "ataId" TEXT NOT NULL,
    "bidItemId" TEXT NOT NULL,
    "quantidadeContratada" DOUBLE PRECISION NOT NULL,
    "quantidadeEmpenhada" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "quantidadeEntregue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "valorUnitario" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "AtaItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Commitment" (
    "id" TEXT NOT NULL,
    "ataId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "numero" TEXT,
    "data" TIMESTAMP(3),
    "obs" TEXT,

    CONSTRAINT "Commitment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommitmentItem" (
    "id" TEXT NOT NULL,
    "commitmentId" TEXT NOT NULL,
    "ataItemId" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "valorTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "valorUnitario" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "CommitmentItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommitmentDelivery" (
    "id" TEXT NOT NULL,
    "commitmentItemId" TEXT NOT NULL,
    "data" TIMESTAMP(3) NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "invoiceNumber" TEXT,

    CONSTRAINT "CommitmentDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AtaAlert" (
    "id" TEXT NOT NULL,
    "ataId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "type" "AlertType" NOT NULL,
    "daysRemaining" INTEGER,

    CONSTRAINT "AtaAlert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT,
    "action" "LogAction" NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "description" TEXT,
    "oldValues" JSONB,
    "newValues" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Company_cnpj_key" ON "Company"("cnpj");

-- CreateIndex
CREATE UNIQUE INDEX "AppSettings_key_key" ON "AppSettings"("key");

-- CreateIndex
CREATE UNIQUE INDEX "Bid_orgao_numeroProcesso_key" ON "Bid"("orgao", "numeroProcesso");

-- CreateIndex
CREATE UNIQUE INDEX "Bid_orgao_numeroEdital_ano_key" ON "Bid"("orgao", "numeroEdital", "ano");

-- CreateIndex
CREATE UNIQUE INDEX "Licitacoes_importJobId_key" ON "Licitacoes"("importJobId");

-- CreateIndex
CREATE UNIQUE INDEX "Licitacoes_bidId_key" ON "Licitacoes"("bidId");

-- CreateIndex
CREATE UNIQUE INDEX "Ata_proposalId_key" ON "Ata"("proposalId");

-- CreateIndex
CREATE UNIQUE INDEX "AtaAlert_ataId_type_daysRemaining_key" ON "AtaAlert"("ataId", "type", "daysRemaining");

-- AddForeignKey
ALTER TABLE "ImportJob" ADD CONSTRAINT "ImportJob_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "Bid"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportJob" ADD CONSTRAINT "ImportJob_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileAsset" ADD CONSTRAINT "FileAsset_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "ImportJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bid" ADD CONSTRAINT "Bid_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BidItem" ADD CONSTRAINT "BidItem_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "Bid"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Licitacoes" ADD CONSTRAINT "Licitacoes_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "Bid"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Licitacoes" ADD CONSTRAINT "Licitacoes_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "ImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Proposal" ADD CONSTRAINT "Proposal_bidId_fkey" FOREIGN KEY ("bidId") REFERENCES "Bid"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProposalItem" ADD CONSTRAINT "ProposalItem_bidItemId_fkey" FOREIGN KEY ("bidItemId") REFERENCES "BidItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProposalItem" ADD CONSTRAINT "ProposalItem_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "Proposal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProposalItem" ADD CONSTRAINT "ProposalItem_suggestedProductId_fkey" FOREIGN KEY ("suggestedProductId") REFERENCES "ProductCatalog"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ata" ADD CONSTRAINT "Ata_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "Proposal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtaItem" ADD CONSTRAINT "AtaItem_ataId_fkey" FOREIGN KEY ("ataId") REFERENCES "Ata"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtaItem" ADD CONSTRAINT "AtaItem_bidItemId_fkey" FOREIGN KEY ("bidItemId") REFERENCES "BidItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Commitment" ADD CONSTRAINT "Commitment_ataId_fkey" FOREIGN KEY ("ataId") REFERENCES "Ata"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitmentItem" ADD CONSTRAINT "CommitmentItem_ataItemId_fkey" FOREIGN KEY ("ataItemId") REFERENCES "AtaItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitmentItem" ADD CONSTRAINT "CommitmentItem_commitmentId_fkey" FOREIGN KEY ("commitmentId") REFERENCES "Commitment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitmentDelivery" ADD CONSTRAINT "CommitmentDelivery_commitmentItemId_fkey" FOREIGN KEY ("commitmentItemId") REFERENCES "CommitmentItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtaAlert" ADD CONSTRAINT "AtaAlert_ataId_fkey" FOREIGN KEY ("ataId") REFERENCES "Ata"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

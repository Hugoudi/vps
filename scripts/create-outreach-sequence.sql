-- Cria a tabela OutreachSequence para cadência PVP (D1, D4, D8, D14, D21)
CREATE TABLE IF NOT EXISTS "OutreachSequence" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "email" TEXT NOT NULL,
    "cnpjFornecedor" TEXT,
    "nomeEmpresa" TEXT,
    "nomeFantasia" TEXT,
    "contratoCacheId" TEXT,
    "numeroControlePNCP" TEXT,
    "step" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "sentAt" TIMESTAMP(3),
    "nextStepAt" TIMESTAMP(3),
    "repliedAt" TIMESTAMP(3),
    "convertedAt" TIMESTAMP(3),
    "signupToken" TEXT,
    "utmCampaign" TEXT,
    "utmSource" TEXT,
    CONSTRAINT "OutreachSequence_pkey" PRIMARY KEY ("id")
);

-- Índices para performance
CREATE INDEX IF NOT EXISTS "OutreachSequence_email_idx" ON "OutreachSequence"("email");
CREATE INDEX IF NOT EXISTS "OutreachSequence_cnpjFornecedor_idx" ON "OutreachSequence"("cnpjFornecedor");
CREATE INDEX IF NOT EXISTS "OutreachSequence_status_nextStepAt_idx" ON "OutreachSequence"("status", "nextStepAt");
CREATE INDEX IF NOT EXISTS "OutreachSequence_nextStepAt_idx" ON "OutreachSequence"("nextStepAt");

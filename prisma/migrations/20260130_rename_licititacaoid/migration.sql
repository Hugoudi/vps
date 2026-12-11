
-- Renomear coluna licicitacaoId -> licitacaoId na tabela Bid (corrige typo)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'Bid' AND column_name = 'licicitacaoId'
  ) THEN
    -- Remover FK e index antigos com typo
    IF EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'Bid_licicitacaoId_fkey' AND table_name = 'Bid') THEN
      ALTER TABLE "Bid" DROP CONSTRAINT "Bid_licicitacaoId_fkey";
    END IF;
    IF EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'Bid' AND indexname = 'Bid_licicitacaoId_key') THEN
      DROP INDEX "Bid_licicitacaoId_key";
    END IF;
    -- Renomear coluna
    ALTER TABLE "Bid" RENAME COLUMN "licicitacaoId" TO "licitacaoId";
  END IF;
END$$;

-- Renomear coluna licicitacaoId -> licitacaoId na tabela ImportJob (corrige typo)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'ImportJob' AND column_name = 'licicitacaoId'
  ) THEN
    IF EXISTS (SELECT 1 FROM pg_indexes WHERE tablename = 'ImportJob' AND indexname = 'ImportJob_licicitacaoId_key') THEN
      DROP INDEX "ImportJob_licicitacaoId_key";
    END IF;
    ALTER TABLE "ImportJob" RENAME COLUMN "licicitacaoId" TO "licitacaoId";
  END IF;
END$$;

-- Adicionar nova constraint com nome correto (caso não exista)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints 
    WHERE constraint_name = 'Bid_licitacaoId_fkey' AND table_name = 'Bid'
  ) THEN
    ALTER TABLE "Bid" ADD CONSTRAINT "Bid_licitacaoId_fkey" 
      FOREIGN KEY ("licitacaoId") REFERENCES "Licitacoes"("id") 
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END$$;

-- Criar novo índice único (caso não exista)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE tablename = 'Bid' AND indexname = 'Bid_licitacaoId_key'
  ) THEN
    CREATE UNIQUE INDEX "Bid_licitacaoId_key" ON "Bid"("licitacaoId");
  END IF;
END$$;

-- Criar índice único para ImportJob (caso não exista)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE tablename = 'ImportJob' AND indexname = 'ImportJob_licitacaoId_key'
  ) THEN
    CREATE UNIQUE INDEX "ImportJob_licitacaoId_key" ON "ImportJob"("licitacaoId");
  END IF;
END$$;

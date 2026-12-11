-- ================================================================
-- Verificação de portais diretamente no Neon
-- Não precisa de script local — roda tudo dentro do banco
-- ================================================================

-- PASSO 1: habilita extensão http (se não estiver ativa)
CREATE EXTENSION IF NOT EXISTS http;

-- PASSO 2: cria função auxiliar de verificação
CREATE OR REPLACE FUNCTION verificar_url(p_url TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
DECLARE
  v_status INTEGER;
BEGIN
  BEGIN
    SELECT status_code INTO v_status
    FROM http_head(p_url);
    RETURN v_status BETWEEN 200 AND 399;
  EXCEPTION WHEN OTHERS THEN
    RETURN false;
  END;
END;
$$;

-- PASSO 3: cria tabela temporária com resultado das verificações
-- (processa em lote de 200 para não travar)
CREATE TEMP TABLE _verificados AS
SELECT 
  id,
  plataforma,
  "baseUrl",
  "isActive",
  CASE
    -- Agregadores nacionais: URL base sempre válida, não testa individualmente
    WHEN plataforma IN ('COMPRASNET', 'LICITACOES_E', 'TCE_SP', 'TCE_MG', 'TCE_BA', 'TCE_GO', 'PORTAL_COMPRAS', 'TUDO_LICITA', 'PUBLICA')
      THEN true
    WHEN plataforma = 'LICITANET' AND "baseUrl" = 'https://www.licitanet.com.br'
      THEN true
    WHEN plataforma = 'BBMNET' AND "baseUrl" = 'https://www.novobbmnet.com.br'
      THEN true
    -- Demais: testa a URL real
    ELSE verificar_url("baseUrl")
  END AS url_ok
FROM "PortalScraperConfig"
WHERE "isActive" = false  -- só testa os inativos (os ativos já estão OK)
LIMIT 500;                -- começa com 500 para não demorar demais

-- PASSO 4: preview — quantos serão ativados
SELECT 
  plataforma,
  COUNT(*) FILTER (WHERE url_ok) AS serao_ativados,
  COUNT(*) FILTER (WHERE NOT url_ok) AS permanecem_inativos,
  COUNT(*) AS total_testados
FROM _verificados
GROUP BY plataforma
ORDER BY serao_ativados DESC;

-- PASSO 5: aplica a atualização
UPDATE "PortalScraperConfig" p
SET "isActive" = true, "updatedAt" = now()
FROM _verificados v
WHERE p.id = v.id AND v.url_ok = true;

-- PASSO 6: relatório final
SELECT 
  plataforma,
  COUNT(*) AS total,
  COUNT(*) FILTER (WHERE "isActive") AS ativos,
  COUNT(*) FILTER (WHERE NOT "isActive") AS inativos
FROM "PortalScraperConfig"
GROUP BY plataforma
ORDER BY ativos DESC;

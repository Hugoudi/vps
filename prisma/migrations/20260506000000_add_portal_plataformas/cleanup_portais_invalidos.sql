-- ================================================================
-- Desativa portais cujas APIs foram confirmadas como inoperantes
-- BLL (404), Licitar Digital (403), Licitanet (403), Betha (DNS),
-- ComprasNet (301 loop), Licitacoes-e (403), TCE-SP/MG/BA/GO (404/DNS)
-- Execute no Neon SQL Editor
-- ================================================================

-- Desativa todos os portais dessas plataformas
UPDATE "PortalScraperConfig"
SET "isActive" = false, "updatedAt" = now()
WHERE plataforma IN (
  'BLL',
  'LICITAR_DIGITAL',
  'LICITANET',
  'BETHA',
  'BBMNET',
  'COMPRASNET',
  'COMPRASNET_SP',
  'LICITACOES_E',
  'TCE_SP',
  'TCE_MG',
  'TCE_BA',
  'TCE_GO',
  'TCE_PR',
  'TCE_RS',
  'COMPRAS_RS',
  'TUDO_LICITA',
  'PUBLICA',
  'PORTAL_COMPRAS'
);

-- Confirma resultado
SELECT
  plataforma,
  COUNT(*) AS total,
  COUNT(*) FILTER (WHERE "isActive") AS ativos,
  COUNT(*) FILTER (WHERE NOT "isActive") AS inativos
FROM "PortalScraperConfig"
GROUP BY plataforma
ORDER BY ativos DESC, total DESC;

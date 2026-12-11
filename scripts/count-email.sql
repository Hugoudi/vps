SELECT 
  COUNT(*) as total,
  COUNT(emailFornecedor) as com_email,
  COUNT(*) - COUNT(emailFornecedor) as sem_email,
  ROUND(COUNT(emailFornecedor) * 100.0 / COUNT(*), 1) as percentual
FROM PncpContratoCache;

SELECT 
  ufOrgao,
  COUNT(*) as total_uf
FROM PncpContratoCache
WHERE emailFornecedor IS NOT NULL
GROUP BY ufOrgao
ORDER BY total_uf DESC
LIMIT 10;

SELECT 
  MAX(dataPublicacao) as mais_recente,
  MIN(dataPublicacao) as mais_antiga
FROM PncpContratoCache;

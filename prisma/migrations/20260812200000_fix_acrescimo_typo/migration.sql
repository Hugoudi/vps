-- Corrige erro de ortografia no enum AditivoTipo
-- ACRESSIMO_QUANTIDADE -> ACRESCIMO_QUANTIDADE
-- Idempotente: so roda se o valor antigo existir

ALTER TYPE "AditivoTipo" RENAME VALUE 'ACRESSIMO_QUANTIDADE' TO 'ACRESCIMO_QUANTIDADE';

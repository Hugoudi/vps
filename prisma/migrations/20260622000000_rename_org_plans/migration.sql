-- Migração: substituir planos antigos (MONITOR/LICITANTE/EQUIPE/AGENCIA/PRO/ENTERPRISE)
-- pelos novos nomes da página pública (ESSENCIAL/PROFESSIONAL/EMPRESARIAL/PERSONALIZADO)

-- 1. Cria o novo enum com os valores desejados
CREATE TYPE "OrgPlan_new" AS ENUM ('FREE', 'ESSENCIAL', 'PROFESSIONAL', 'EMPRESARIAL', 'PERSONALIZADO');

-- 2. Remove o default da coluna para permitir alteração de tipo
ALTER TABLE "Organization" ALTER COLUMN plan DROP DEFAULT;

-- 3. Adiciona coluna temporária de texto para mapear os valores
ALTER TABLE "Organization" ADD COLUMN plan_new text;

UPDATE "Organization" SET plan_new = plan::text;

UPDATE "Organization" SET plan_new = 'ESSENCIAL'    WHERE plan_new IN ('MONITOR');
UPDATE "Organization" SET plan_new = 'PROFESSIONAL'  WHERE plan_new IN ('LICITANTE', 'PRO');
UPDATE "Organization" SET plan_new = 'EMPRESARIAL'  WHERE plan_new IN ('EQUIPE', 'ENTERPRISE');
UPDATE "Organization" SET plan_new = 'PERSONALIZADO'  WHERE plan_new IN ('AGENCIA');

-- 4. Altera o tipo da coluna para o novo enum usando os valores mapeados
ALTER TABLE "Organization" ALTER COLUMN plan TYPE "OrgPlan_new" USING plan_new::"OrgPlan_new";

-- 5. Restaura o default
ALTER TABLE "Organization" ALTER COLUMN plan SET DEFAULT 'FREE';

-- 6. Remove a coluna temporária e o enum antigo
ALTER TABLE "Organization" DROP COLUMN plan_new;

DROP TYPE "OrgPlan";

ALTER TYPE "OrgPlan_new" RENAME TO "OrgPlan";

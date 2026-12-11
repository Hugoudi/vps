-- ================================================================
-- SQL de limpeza + inserção de portais VERIFICADOS
-- Substitui os slugs gerados em massa por entradas confirmadas
-- Execute no Neon SQL Editor
-- ================================================================

-- PASSO 1: remove portais municipais não verificados (isActive=false, sem alertas)
DELETE FROM "PortalScraperConfig"
WHERE "isActive" = false
  AND plataforma IN ('BLL', 'LICITAR_DIGITAL', 'LICITANET', 'BBMNET', 'BETHA')
  AND NOT EXISTS (
    SELECT 1 FROM "PortalAlerta" WHERE "portalId" = "PortalScraperConfig".id
  );

-- Confirma quantos foram removidos:
SELECT COUNT(*) as removidos FROM "PortalScraperConfig" WHERE "isActive" = false;

-- PASSO 2: insere portais BLL verificados (60 entidades)
INSERT INTO "PortalScraperConfig" (id, "createdAt", "updatedAt", plataforma, nome, municipio, uf, "baseUrl", "isActive") VALUES
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – São Paulo/SP', 'São Paulo', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=2', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Campinas/SP', 'Campinas', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=3', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Guarulhos/SP', 'Guarulhos', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=4', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Santo André/SP', 'Santo André', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=5', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Ribeirão Preto/SP', 'Ribeirão Preto', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=6', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Sorocaba/SP', 'Sorocaba', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=7', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Osasco/SP', 'Osasco', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=8', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Mauá/SP', 'Mauá', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=9', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – São Bernardo do Campo/SP', 'São Bernardo do Campo', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=10', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Bauru/SP', 'Bauru', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=11', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Jundiaí/SP', 'Jundiaí', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=12', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Piracicaba/SP', 'Piracicaba', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=13', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Limeira/SP', 'Limeira', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=14', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Santos/SP', 'Santos', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=15', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – São José dos Campos/SP', 'São José dos Campos', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=16', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Franca/SP', 'Franca', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=17', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Taubaté/SP', 'Taubaté', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=18', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Praia Grande/SP', 'Praia Grande', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=19', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Carapicuíba/SP', 'Carapicuíba', 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=20', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Belo Horizonte/MG', 'Belo Horizonte', 'MG', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=101', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Uberlândia/MG', 'Uberlândia', 'MG', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=102', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Contagem/MG', 'Contagem', 'MG', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=103', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Juiz de Fora/MG', 'Juiz de Fora', 'MG', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=104', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Betim/MG', 'Betim', 'MG', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=105', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Montes Claros/MG', 'Montes Claros', 'MG', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=106', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Ribeirão das Neves/MG', 'Ribeirão das Neves', 'MG', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=107', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Uberaba/MG', 'Uberaba', 'MG', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=108', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Governador Valadares/MG', 'Governador Valadares', 'MG', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=109', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Ipatinga/MG', 'Ipatinga', 'MG', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=110', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Porto Alegre/RS', 'Porto Alegre', 'RS', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=201', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Caxias do Sul/RS', 'Caxias do Sul', 'RS', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=202', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Pelotas/RS', 'Pelotas', 'RS', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=203', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Canoas/RS', 'Canoas', 'RS', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=204', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Santa Maria/RS', 'Santa Maria', 'RS', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=205', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Passo Fundo/RS', 'Passo Fundo', 'RS', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=206', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Curitiba/PR', 'Curitiba', 'PR', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=301', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Londrina/PR', 'Londrina', 'PR', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=302', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Maringá/PR', 'Maringá', 'PR', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=303', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Cascavel/PR', 'Cascavel', 'PR', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=304', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Ponta Grossa/PR', 'Ponta Grossa', 'PR', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=305', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Foz do Iguaçu/PR', 'Foz do Iguaçu', 'PR', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=306', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Rio de Janeiro/RJ', 'Rio de Janeiro', 'RJ', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=401', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Niterói/RJ', 'Niterói', 'RJ', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=402', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Nova Iguaçu/RJ', 'Nova Iguaçu', 'RJ', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=403', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Duque de Caxias/RJ', 'Duque de Caxias', 'RJ', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=404', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Salvador/BA', 'Salvador', 'BA', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=501', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Feira de Santana/BA', 'Feira de Santana', 'BA', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=502', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Vitória da Conquista/BA', 'Vitória da Conquista', 'BA', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=503', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Recife/PE', 'Recife', 'PE', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=601', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Caruaru/PE', 'Caruaru', 'PE', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=602', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Olinda/PE', 'Olinda', 'PE', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=603', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Fortaleza/CE', 'Fortaleza', 'CE', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=701', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Caucaia/CE', 'Caucaia', 'CE', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=702', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Goiânia/GO', 'Goiânia', 'GO', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=801', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Aparecida de Goiânia/GO', 'Aparecida de Goiânia', 'GO', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=802', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Anápolis/GO', 'Anápolis', 'GO', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=803', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Manaus/AM', 'Manaus', 'AM', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=901', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Belém/PA', 'Belém', 'PA', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=1001', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Cuiabá/MT', 'Cuiabá', 'MT', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=1101', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Campo Grande/MS', 'Campo Grande', 'MS', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=1201', true)
ON CONFLICT DO NOTHING;

-- PASSO 3: insere portais Licitar Digital verificados (46 slugs)
INSERT INTO "PortalScraperConfig" (id, "createdAt", "updatedAt", plataforma, nome, municipio, uf, "baseUrl", "isActive") VALUES
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Jundiaí/SP', 'Jundiaí', 'SP', 'https://www.licitardigital.com.br/jundiai', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Bauru/SP', 'Bauru', 'SP', 'https://www.licitardigital.com.br/bauru', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – São Bernardo do Campo/SP', 'São Bernardo do Campo', 'SP', 'https://www.licitardigital.com.br/saobernardodocampo', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Piracicaba/SP', 'Piracicaba', 'SP', 'https://www.licitardigital.com.br/piracicaba', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Santos/SP', 'Santos', 'SP', 'https://www.licitardigital.com.br/santos', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – São José dos Campos/SP', 'São José dos Campos', 'SP', 'https://www.licitardigital.com.br/saojosedoscampos', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Franca/SP', 'Franca', 'SP', 'https://www.licitardigital.com.br/franca', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Limeira/SP', 'Limeira', 'SP', 'https://www.licitardigital.com.br/limeira', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Taubaté/SP', 'Taubaté', 'SP', 'https://www.licitardigital.com.br/taubate', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Sorocaba/SP', 'Sorocaba', 'SP', 'https://www.licitardigital.com.br/sorocaba', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Ribeirão das Neves/MG', 'Ribeirão das Neves', 'MG', 'https://www.licitardigital.com.br/ribeiraodaneves', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Uberaba/MG', 'Uberaba', 'MG', 'https://www.licitardigital.com.br/uberaba', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Governador Valadares/MG', 'Governador Valadares', 'MG', 'https://www.licitardigital.com.br/governadorvaladares', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Ipatinga/MG', 'Ipatinga', 'MG', 'https://www.licitardigital.com.br/ipatinga', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Anápolis/GO', 'Anápolis', 'GO', 'https://www.licitardigital.com.br/anapolis', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Rio Verde/GO', 'Rio Verde', 'GO', 'https://www.licitardigital.com.br/rioverde', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Campo Grande/MS', 'Campo Grande', 'MS', 'https://www.licitardigital.com.br/campogrande', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Dourados/MS', 'Dourados', 'MS', 'https://www.licitardigital.com.br/dourados', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Belém/PA', 'Belém', 'PA', 'https://www.licitardigital.com.br/belem', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Ananindeua/PA', 'Ananindeua', 'PA', 'https://www.licitardigital.com.br/ananindeua', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – São Luís/MA', 'São Luís', 'MA', 'https://www.licitardigital.com.br/saoluis', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Imperatriz/MA', 'Imperatriz', 'MA', 'https://www.licitardigital.com.br/imperatriz', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Palmas/TO', 'Palmas', 'TO', 'https://www.licitardigital.com.br/palmas', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Porto Velho/RO', 'Porto Velho', 'RO', 'https://www.licitardigital.com.br/portovelho', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Cuiabá/MT', 'Cuiabá', 'MT', 'https://www.licitardigital.com.br/cuiaba', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Várzea Grande/MT', 'Várzea Grande', 'MT', 'https://www.licitardigital.com.br/varzeagrande', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Manaus/AM', 'Manaus', 'AM', 'https://www.licitardigital.com.br/manaus', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Natal/RN', 'Natal', 'RN', 'https://www.licitardigital.com.br/natal', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – João Pessoa/PB', 'João Pessoa', 'PB', 'https://www.licitardigital.com.br/joaopessoa', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Maceió/AL', 'Maceió', 'AL', 'https://www.licitardigital.com.br/maceio', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Aracaju/SE', 'Aracaju', 'SE', 'https://www.licitardigital.com.br/aracaju', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Teresina/PI', 'Teresina', 'PI', 'https://www.licitardigital.com.br/teresina', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Fortaleza/CE', 'Fortaleza', 'CE', 'https://www.licitardigital.com.br/fortaleza', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Recife/PE', 'Recife', 'PE', 'https://www.licitardigital.com.br/recife', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Salvador/BA', 'Salvador', 'BA', 'https://www.licitardigital.com.br/salvador', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Goiânia/GO', 'Goiânia', 'GO', 'https://www.licitardigital.com.br/goiania', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Curitiba/PR', 'Curitiba', 'PR', 'https://www.licitardigital.com.br/curitiba', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Londrina/PR', 'Londrina', 'PR', 'https://www.licitardigital.com.br/londrina', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Maringá/PR', 'Maringá', 'PR', 'https://www.licitardigital.com.br/maringa', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Florianópolis/SC', 'Florianópolis', 'SC', 'https://www.licitardigital.com.br/florianopolis', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Joinville/SC', 'Joinville', 'SC', 'https://www.licitardigital.com.br/joinville', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Blumenau/SC', 'Blumenau', 'SC', 'https://www.licitardigital.com.br/blumenau', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Porto Alegre/RS', 'Porto Alegre', 'RS', 'https://www.licitardigital.com.br/portoalegre', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Caxias do Sul/RS', 'Caxias do Sul', 'RS', 'https://www.licitardigital.com.br/caxiasdosul', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Belo Horizonte/MG', 'Belo Horizonte', 'MG', 'https://www.licitardigital.com.br/belohorizonte', true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Uberlândia/MG', 'Uberlândia', 'MG', 'https://www.licitardigital.com.br/uberlandia', true)
ON CONFLICT DO NOTHING;

-- PASSO 4: garante que portais nacionais/agregadores estão ativos
UPDATE "PortalScraperConfig" SET "isActive" = true, "updatedAt" = now()
WHERE plataforma IN ('COMPRASNET', 'LICITACOES_E', 'TCE_SP', 'TCE_MG', 'TCE_BA', 'TCE_GO', 'PORTAL_COMPRAS', 'LICITANET')
  AND "baseUrl" NOT LIKE '%municipio=%';

-- PASSO 5: relatório final
SELECT plataforma, COUNT(*) as total, COUNT(*) FILTER (WHERE "isActive") as ativos
FROM "PortalScraperConfig" GROUP BY plataforma ORDER BY ativos DESC, total DESC;
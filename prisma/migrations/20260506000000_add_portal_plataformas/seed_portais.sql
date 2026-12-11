-- ============================================================
-- 1. MIGRATION — adiciona novos valores ao enum PortalPlataforma
-- ============================================================
ALTER TYPE "PortalPlataforma" ADD VALUE IF NOT EXISTS 'LICITAR_DIGITAL';
ALTER TYPE "PortalPlataforma" ADD VALUE IF NOT EXISTS 'COMPRASNET';
ALTER TYPE "PortalPlataforma" ADD VALUE IF NOT EXISTS 'LICITACOES_E';
ALTER TYPE "PortalPlataforma" ADD VALUE IF NOT EXISTS 'TCE_SP';
ALTER TYPE "PortalPlataforma" ADD VALUE IF NOT EXISTS 'TCE_MG';
ALTER TYPE "PortalPlataforma" ADD VALUE IF NOT EXISTS 'TCE_BA';
ALTER TYPE "PortalPlataforma" ADD VALUE IF NOT EXISTS 'TCE_GO';
ALTER TYPE "PortalPlataforma" ADD VALUE IF NOT EXISTS 'COMPRAS_RS';
ALTER TYPE "PortalPlataforma" ADD VALUE IF NOT EXISTS 'TUDO_LICITA';
ALTER TYPE "PortalPlataforma" ADD VALUE IF NOT EXISTS 'PUBLICA';

-- ============================================================
-- 2. SEED — portais nacionais e municipais
--    Usa INSERT ... ON CONFLICT DO NOTHING (idempotente)
-- ============================================================

-- ── Portais Nacionais Agregadores ────────────────────────────────────────────
INSERT INTO "PortalScraperConfig" (id, "createdAt", "updatedAt", plataforma, nome, municipio, uf, "baseUrl", "isActive")
VALUES
  (gen_random_uuid(), now(), now(), 'BLL',             'BLL Compras – Portal Nacional',            NULL, NULL, 'https://bllcompras.com',                         true),
  (gen_random_uuid(), now(), now(), 'LICITANET',       'Licitanet – Portal Nacional',              NULL, NULL, 'https://www.licitanet.com.br',                   true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Portal Nacional',        NULL, NULL, 'https://www.licitardigital.com.br',              true),
  (gen_random_uuid(), now(), now(), 'COMPRASNET',      'ComprasNet Federal',                       NULL, NULL, 'https://www.comprasnet.gov.br',                  true),
  (gen_random_uuid(), now(), now(), 'LICITACOES_E',    'Licitações-e (Banco do Brasil)',           NULL, NULL, 'https://licitacoes-e.serpro.gov.br',             true),
  (gen_random_uuid(), now(), now(), 'PORTAL_COMPRAS',  'Portal de Compras Públicas – Nacional',   NULL, NULL, 'https://www.portaldecompraspublicas.com.br',     true),
  (gen_random_uuid(), now(), now(), 'BBMNET',          'BbmNet – Portal Nacional',                NULL, NULL, 'https://www.novobbmnet.com.br',                  false),
  (gen_random_uuid(), now(), now(), 'COMPRASNET_SP',   'BEC-SP – Bolsa Eletrônica de Compras SP', NULL, NULL, 'https://www.bec.sp.gov.br',                      false),
  (gen_random_uuid(), now(), now(), 'TCE_SP',          'TCE-SP – e-Negócios Públicos',            NULL, NULL, 'https://www.negociospublicos.com.br',             true),
  (gen_random_uuid(), now(), now(), 'TCE_MG',          'TCE-MG – Portal de Licitações',           NULL, NULL, 'https://licitacao.tce.mg.gov.br',                true),
  (gen_random_uuid(), now(), now(), 'TCE_BA',          'TCE-BA – LICON',                          NULL, NULL, 'https://licon.tce.ba.gov.br',                    true),
  (gen_random_uuid(), now(), now(), 'TCE_GO',          'TCE-GO – e-Compras GO',                   NULL, NULL, 'https://licitacoes.tce.go.gov.br',               true),
  (gen_random_uuid(), now(), now(), 'TCE_PR',          'TCE-PR – Portal de Licitações Municipais',NULL, NULL, 'https://servicos.tce.pr.gov.br',                 false),
  (gen_random_uuid(), now(), now(), 'TCE_RS',          'TCE-RS – LicitaCon Cidadão',              NULL, NULL, 'https://portal.tce.rs.gov.br',                   false),
  (gen_random_uuid(), now(), now(), 'COMPRAS_RS',      'Compras RS – compras.rs.gov.br',          NULL, NULL, 'https://compras.rs.gov.br',                      false),
  (gen_random_uuid(), now(), now(), 'TUDO_LICITA',     'Tudo Licita – Portal Nacional',           NULL, NULL, 'https://www.tudolicita.com.br',                  false),
  (gen_random_uuid(), now(), now(), 'PUBLICA',         'Pública (Softplan) – Portal Nacional',   NULL, NULL, 'https://publica.softplan.com.br',                false)
ON CONFLICT DO NOTHING;

-- ── Betha e-Compras — instâncias municipais ───────────────────────────────────
INSERT INTO "PortalScraperConfig" (id, "createdAt", "updatedAt", plataforma, nome, municipio, uf, "baseUrl", "isActive")
VALUES
  -- Santa Catarina
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Blumenau/SC',           'Blumenau',           'SC', 'https://blumenau.e-gov.betha.com.br',           false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Joinville/SC',          'Joinville',          'SC', 'https://joinville.e-gov.betha.com.br',          false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Florianópolis/SC',      'Florianópolis',      'SC', 'https://florianopolis.e-gov.betha.com.br',      false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Chapecó/SC',            'Chapecó',            'SC', 'https://chapeco.e-gov.betha.com.br',            false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Itajaí/SC',             'Itajaí',             'SC', 'https://itajai.e-gov.betha.com.br',             false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Criciúma/SC',           'Criciúma',           'SC', 'https://criciuma.e-gov.betha.com.br',           false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Lages/SC',              'Lages',              'SC', 'https://lages.e-gov.betha.com.br',              false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – São José/SC',           'São José',           'SC', 'https://saojose.e-gov.betha.com.br',            false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Palhoça/SC',            'Palhoça',            'SC', 'https://palhoca.e-gov.betha.com.br',            false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Balneário Camboriú/SC', 'Balneário Camboriú', 'SC', 'https://balneariocamboriu.e-gov.betha.com.br',  false),
  -- Paraná
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Curitiba/PR',           'Curitiba',           'PR', 'https://curitiba.e-gov.betha.com.br',           false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Londrina/PR',           'Londrina',           'PR', 'https://londrina.e-gov.betha.com.br',           false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Maringá/PR',            'Maringá',            'PR', 'https://maringa.e-gov.betha.com.br',            false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Cascavel/PR',           'Cascavel',           'PR', 'https://cascavel.e-gov.betha.com.br',           false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Ponta Grossa/PR',       'Ponta Grossa',       'PR', 'https://pontagrossa.e-gov.betha.com.br',        false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Foz do Iguaçu/PR',      'Foz do Iguaçu',      'PR', 'https://foz.e-gov.betha.com.br',                false),
  -- Rio Grande do Sul
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Caxias do Sul/RS',      'Caxias do Sul',      'RS', 'https://caxiasdosul.e-gov.betha.com.br',        false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Pelotas/RS',            'Pelotas',            'RS', 'https://pelotas.e-gov.betha.com.br',            false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Canoas/RS',             'Canoas',             'RS', 'https://canoas.e-gov.betha.com.br',             false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Santa Maria/RS',        'Santa Maria',        'RS', 'https://santamaria.e-gov.betha.com.br',         false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Passo Fundo/RS',        'Passo Fundo',        'RS', 'https://passofundo.e-gov.betha.com.br',         false),
  -- Minas Gerais
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Uberlândia/MG',         'Uberlândia',         'MG', 'https://uberlandia.e-gov.betha.com.br',         false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Contagem/MG',           'Contagem',           'MG', 'https://contagem.e-gov.betha.com.br',           false),
  (gen_random_uuid(), now(), now(), 'BETHA', 'Betha – Juiz de Fora/MG',       'Juiz de Fora',       'MG', 'https://juizdefora.e-gov.betha.com.br',         false)
ON CONFLICT DO NOTHING;

-- ── BLL — principais municípios por UF ────────────────────────────────────────
INSERT INTO "PortalScraperConfig" (id, "createdAt", "updatedAt", plataforma, nome, municipio, uf, "baseUrl", "isActive")
VALUES
  -- São Paulo
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – São Paulo/SP',            'São Paulo',            'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=100001', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Campinas/SP',             'Campinas',             'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=100002', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Guarulhos/SP',            'Guarulhos',            'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=100003', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Santo André/SP',          'Santo André',          'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=100004', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Ribeirão Preto/SP',       'Ribeirão Preto',       'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=100005', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Sorocaba/SP',             'Sorocaba',             'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=100006', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Mauá/SP',                 'Mauá',                 'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=100007', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Osasco/SP',               'Osasco',               'SP', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=100008', true),
  -- Minas Gerais
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Belo Horizonte/MG',       'Belo Horizonte',       'MG', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=200001', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Uberlândia/MG',           'Uberlândia',           'MG', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=200002', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Contagem/MG',             'Contagem',             'MG', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=200003', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Juiz de Fora/MG',         'Juiz de Fora',         'MG', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=200004', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Betim/MG',                'Betim',                'MG', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=200005', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Montes Claros/MG',        'Montes Claros',        'MG', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=200006', true),
  -- Rio de Janeiro
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Rio de Janeiro/RJ',       'Rio de Janeiro',       'RJ', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=300001', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Niterói/RJ',              'Niterói',              'RJ', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=300002', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Nova Iguaçu/RJ',          'Nova Iguaçu',          'RJ', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=300003', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Duque de Caxias/RJ',      'Duque de Caxias',      'RJ', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=300004', true),
  -- Rio Grande do Sul
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Porto Alegre/RS',         'Porto Alegre',         'RS', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=400001', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Caxias do Sul/RS',        'Caxias do Sul',        'RS', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=400002', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Pelotas/RS',              'Pelotas',              'RS', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=400003', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Canoas/RS',               'Canoas',               'RS', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=400004', true),
  -- Paraná
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Curitiba/PR',             'Curitiba',             'PR', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=500001', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Londrina/PR',             'Londrina',             'PR', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=500002', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Maringá/PR',              'Maringá',              'PR', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=500003', true),
  -- Bahia
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Salvador/BA',             'Salvador',             'BA', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=600001', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Feira de Santana/BA',     'Feira de Santana',     'BA', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=600002', true),
  -- Pernambuco
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Recife/PE',               'Recife',               'PE', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=700001', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Caruaru/PE',              'Caruaru',              'PE', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=700002', true),
  -- Ceará
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Fortaleza/CE',            'Fortaleza',            'CE', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=800001', true),
  -- Goiás
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Goiânia/GO',              'Goiânia',              'GO', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=900001', true),
  (gen_random_uuid(), now(), now(), 'BLL', 'BLL – Aparecida de Goiânia/GO', 'Aparecida de Goiânia', 'GO', 'https://bllcompras.com/Home/Licitacoes?codigoEntidade=900002', true)
ON CONFLICT DO NOTHING;

-- ── Licitar Digital — principais municípios ────────────────────────────────────
INSERT INTO "PortalScraperConfig" (id, "createdAt", "updatedAt", plataforma, nome, municipio, uf, "baseUrl", "isActive")
VALUES
  -- São Paulo
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Jundiaí/SP',              'Jundiaí',              'SP', 'https://www.licitardigital.com.br/jundiai',              true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Bauru/SP',                'Bauru',                'SP', 'https://www.licitardigital.com.br/bauru',                true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – São Bernardo do Campo/SP','São Bernardo do Campo','SP', 'https://www.licitardigital.com.br/saobernardodocampo',   true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Piracicaba/SP',           'Piracicaba',           'SP', 'https://www.licitardigital.com.br/piracicaba',           true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Santos/SP',               'Santos',               'SP', 'https://www.licitardigital.com.br/santos',               true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – São José dos Campos/SP',  'São José dos Campos',  'SP', 'https://www.licitardigital.com.br/saojosedoscampos',     true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Franca/SP',               'Franca',               'SP', 'https://www.licitardigital.com.br/franca',               true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Limeira/SP',              'Limeira',              'SP', 'https://www.licitardigital.com.br/limeira',              true),
  -- Minas Gerais
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Ribeirão das Neves/MG',  'Ribeirão das Neves',   'MG', 'https://www.licitardigital.com.br/ribeiraodaneves',      true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Uberaba/MG',              'Uberaba',              'MG', 'https://www.licitardigital.com.br/uberaba',              true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Governador Valadares/MG', 'Governador Valadares', 'MG', 'https://www.licitardigital.com.br/governadorvaladares',  true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Ipatinga/MG',             'Ipatinga',             'MG', 'https://www.licitardigital.com.br/ipatinga',             true),
  -- Goiás
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Anápolis/GO',             'Anápolis',             'GO', 'https://www.licitardigital.com.br/anapolis',             true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Rio Verde/GO',            'Rio Verde',            'GO', 'https://www.licitardigital.com.br/rioverde',             true),
  -- Mato Grosso do Sul
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Campo Grande/MS',         'Campo Grande',         'MS', 'https://www.licitardigital.com.br/campogrande',          true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Dourados/MS',             'Dourados',             'MS', 'https://www.licitardigital.com.br/dourados',             true),
  -- Pará
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Belém/PA',                'Belém',                'PA', 'https://www.licitardigital.com.br/belem',                true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Ananindeua/PA',           'Ananindeua',           'PA', 'https://www.licitardigital.com.br/ananindeua',           true),
  -- Maranhão
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – São Luís/MA',             'São Luís',             'MA', 'https://www.licitardigital.com.br/saoluis',              true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Imperatriz/MA',           'Imperatriz',           'MA', 'https://www.licitardigital.com.br/imperatriz',           true),
  -- Norte/Centro-Oeste
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Palmas/TO',               'Palmas',               'TO', 'https://www.licitardigital.com.br/palmas',               true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Porto Velho/RO',          'Porto Velho',          'RO', 'https://www.licitardigital.com.br/portovelho',           true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Cuiabá/MT',               'Cuiabá',               'MT', 'https://www.licitardigital.com.br/cuiaba',               true),
  (gen_random_uuid(), now(), now(), 'LICITAR_DIGITAL', 'Licitar Digital – Várzea Grande/MT',        'Várzea Grande',        'MT', 'https://www.licitardigital.com.br/varzeagrande',         true)
ON CONFLICT DO NOTHING;

-- ── Licitanet — municípios por UF ─────────────────────────────────────────────
INSERT INTO "PortalScraperConfig" (id, "createdAt", "updatedAt", plataforma, nome, municipio, uf, "baseUrl", "isActive")
VALUES
  (gen_random_uuid(), now(), now(), 'LICITANET', 'Licitanet – Manaus/AM',         'Manaus',         'AM', 'https://www.licitanet.com.br', true),
  (gen_random_uuid(), now(), now(), 'LICITANET', 'Licitanet – Macapá/AP',         'Macapá',         'AP', 'https://www.licitanet.com.br', true),
  (gen_random_uuid(), now(), now(), 'LICITANET', 'Licitanet – Boa Vista/RR',      'Boa Vista',      'RR', 'https://www.licitanet.com.br', true),
  (gen_random_uuid(), now(), now(), 'LICITANET', 'Licitanet – Rio Branco/AC',     'Rio Branco',     'AC', 'https://www.licitanet.com.br', true),
  (gen_random_uuid(), now(), now(), 'LICITANET', 'Licitanet – Natal/RN',          'Natal',          'RN', 'https://www.licitanet.com.br', true),
  (gen_random_uuid(), now(), now(), 'LICITANET', 'Licitanet – João Pessoa/PB',    'João Pessoa',    'PB', 'https://www.licitanet.com.br', true),
  (gen_random_uuid(), now(), now(), 'LICITANET', 'Licitanet – Maceió/AL',         'Maceió',         'AL', 'https://www.licitanet.com.br', true),
  (gen_random_uuid(), now(), now(), 'LICITANET', 'Licitanet – Aracaju/SE',        'Aracaju',        'SE', 'https://www.licitanet.com.br', true),
  (gen_random_uuid(), now(), now(), 'LICITANET', 'Licitanet – Teresina/PI',       'Teresina',       'PI', 'https://www.licitanet.com.br', true),
  (gen_random_uuid(), now(), now(), 'LICITANET', 'Licitanet – Vitória/ES',        'Vitória',        'ES', 'https://www.licitanet.com.br', true),
  (gen_random_uuid(), now(), now(), 'LICITANET', 'Licitanet – Florianópolis/SC',  'Florianópolis',  'SC', 'https://www.licitanet.com.br', true),
  (gen_random_uuid(), now(), now(), 'LICITANET', 'Licitanet – Brasília/DF',       'Brasília',       'DF', 'https://www.licitanet.com.br', true)
ON CONFLICT DO NOTHING;

-- ── Verificação final ─────────────────────────────────────────────────────────
SELECT plataforma, COUNT(*) as total, COUNT(*) FILTER (WHERE "isActive") as ativos
FROM "PortalScraperConfig"
GROUP BY plataforma
ORDER BY total DESC;

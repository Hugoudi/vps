/**
 * prisma/seed.ts
 *
 * Cadastra os portais de scraping iniciais.
 * Execute com: npm run seed
 *
 * BLL e Licitanet são portais agregadores nacionais — uma única entrada serve.
 * Betha é descentralizado — cada município tem seu próprio portal.
 * Para Betha, o scraper espera a origem do portal Betha, ex: https://municipio.e-gov.betha.com.br.
 * As entradas Betha marcadas isActive:false precisam de URL verificada antes de ativar.
 */

import { PrismaClient, PortalPlataforma } from "@prisma/client"
import bcrypt from "bcryptjs"

const prisma = new PrismaClient()

interface PortalSeed {
  plataforma: PortalPlataforma
  nome: string
  municipio?: string
  uf?: string
  baseUrl: string
  isActive: boolean
}

const PORTAIS: PortalSeed[] = [

  // ══════════════════════════════════════════════════════════════════════════
  // PORTAIS NACIONAIS AGREGADORES (1 entrada = todos os municípios)
  // ══════════════════════════════════════════════════════════════════════════

  { plataforma: "BLL",            nome: "BLL Compras – Portal Nacional",             baseUrl: "https://bllcompras.com",                        isActive: true  },
  { plataforma: "LICITANET",      nome: "Licitanet – Portal Nacional",               baseUrl: "https://www.licitanet.com.br",                  isActive: true  },
  { plataforma: "LICITAR_DIGITAL",nome: "Licitar Digital – Portal Nacional",         baseUrl: "https://www.licitardigital.com.br",             isActive: true  },
  { plataforma: "COMPRASNET",     nome: "ComprasNet Federal (comprasnet.gov.br)",    baseUrl: "https://www.comprasnet.gov.br",                 isActive: true  },
  { plataforma: "COMPRASNET",     nome: "ComprasGov (compras.gov.br)",               baseUrl: "https://www.compras.gov.br",                    isActive: true  },
  { plataforma: "LICITACOES_E",   nome: "Licitações-e (Banco do Brasil)",            baseUrl: "https://www.licitacoes-e.com.br",              isActive: true  },
  { plataforma: "PORTAL_COMPRAS", nome: "Portal de Compras Públicas – Nacional",     baseUrl: "https://www.portaldecompraspublicas.com.br",    isActive: true  },
  { plataforma: "BBMNET",         nome: "BbmNet – Portal Nacional",                 baseUrl: "https://www.novobbmnet.com.br",                 isActive: false },
  { plataforma: "COMPRASNET_SP",  nome: "BEC-SP – Bolsa Eletrônica de Compras SP",  baseUrl: "https://www.bec.sp.gov.br",                    isActive: false },
  { plataforma: "TCE_SP",         nome: "TCE-SP – e-Negócios Públicos",             baseUrl: "https://www.negociospublicos.com.br",           isActive: true  },
  { plataforma: "TCE_MG",         nome: "TCE-MG – Portal de Licitações",            baseUrl: "https://compras.mg.gov.br",                     isActive: true  },
  { plataforma: "TCE_BA",         nome: "TCE-BA – LICON",                           baseUrl: "https://www.tce.ba.gov.br/servicos/licitacoes", isActive: true  },
  { plataforma: "TCE_GO",         nome: "TCE-GO – e-Compras GO",                   baseUrl: "https://portal.tce.go.gov.br/licitacoes/licitacoes", isActive: true  },
  { plataforma: "TCE_PR",         nome: "TCE-PR – Portal de Licitações Municipais", baseUrl: "https://pncp.tce.pr.gov.br",                  isActive: true  },
  { plataforma: "TCE_RS",         nome: "TCE-RS – LicitaCon Cidadão",              baseUrl: "https://portal.tce.rs.gov.br/aplicprod/f?p=50500:19:::NO:::", isActive: true  },
  { plataforma: "COMPRAS_RS",     nome: "Compras RS – compras.rs.gov.br",          baseUrl: "https://compras.rs.gov.br",                    isActive: false },
  { plataforma: "TUDO_LICITA",    nome: "Tudo Licita – Portal Nacional",           baseUrl: "https://www.tudolicita.com.br",                isActive: false },
  { plataforma: "PUBLICA",        nome: "Pública (Softplan) – Portal Nacional",    baseUrl: "https://publica.softplan.com.br",              isActive: false },

  // ══════════════════════════════════════════════════════════════════════════
  // PLATAFORMAS DO LICITANTE PRIME (cobertura competitiva)
  // BNC: Bolsa Nacional de Compras (mesma plataforma da BLL)
  // COMPRAS_MG: Portal de Compras de Minas Gerais
  // PROCERGS: Portal de Compras da PROCERGS/RS
  // FIORILLI: Plataforma Fiorilli (municipal)
  // LICITA_MAIS_BRASIL: Licita+Brasil (precisa SCRAPER_WORKER_URL - SPA React)
  // ══════════════════════════════════════════════════════════════════════════
  { plataforma: "BNC",                nome: "BNC – Bolsa Nacional de Compras",         baseUrl: "https://bnccompras.com",                       isActive: true  },
  { plataforma: "COMPRAS_MG",         nome: "Compras MG – Portal de Minas Gerais",     baseUrl: "https://www.compras.mg.gov.br",               isActive: true  },
  { plataforma: "PROCERGS",           nome: "PROCERGS – Portal de Compras RS",         baseUrl: "https://www.procergs.rs.gov.br",              isActive: true  },
  { plataforma: "FIORILLI",           nome: "Fiorilli – Plataforma Municipal",         baseUrl: "https://www.fiorilli.com.br",                 isActive: true  },
  { plataforma: "LICITA_MAIS_BRASIL", nome: "Licita+Brasil – Portal Nacional",         baseUrl: "https://licitamaisbrasil.com.br",             isActive: false },

  // ══════════════════════════════════════════════════════════════════════════
  // FONTES NÃO-PNCP (equivalente ao ALERTA do Licitante Prime)
  // DOU: Diário Oficial da União — avisos de licitação de órgãos federais
  // Comprasnet BA: Portal de licitações da Bahia (não integrado ao PNCP)
  // ══════════════════════════════════════════════════════════════════════════
  { plataforma: "DOU",             nome: "Diário Oficial da União – Seção 3",        baseUrl: "https://www.in.gov.br/consulta/-/busca_avancada", isActive: true  },
  { plataforma: "COMPRASNET_BA",   nome: "Comprasnet Bahia",                          baseUrl: "https://www.comprasnet.ba.gov.br",               isActive: true  },

  // ══════════════════════════════════════════════════════════════════════════
  // BETHA e-COMPRAS — instâncias municipais (padrão: {slug}.e-gov.betha.com.br)
  // ══════════════════════════════════════════════════════════════════════════

  // Santa Catarina
  { plataforma: "BETHA", nome: "Betha – Blumenau/SC",        municipio: "Blumenau",        uf: "SC", baseUrl: "https://blumenau.e-gov.betha.com.br",        isActive: false },
  { plataforma: "BETHA", nome: "Betha – Joinville/SC",       municipio: "Joinville",       uf: "SC", baseUrl: "https://joinville.e-gov.betha.com.br",       isActive: false },
  { plataforma: "BETHA", nome: "Betha – Florianópolis/SC",   municipio: "Florianópolis",   uf: "SC", baseUrl: "https://florianopolis.e-gov.betha.com.br",   isActive: false },
  { plataforma: "BETHA", nome: "Betha – Chapecó/SC",         municipio: "Chapecó",         uf: "SC", baseUrl: "https://chapeco.e-gov.betha.com.br",         isActive: false },
  { plataforma: "BETHA", nome: "Betha – Itajaí/SC",          municipio: "Itajaí",          uf: "SC", baseUrl: "https://itajai.e-gov.betha.com.br",          isActive: false },
  { plataforma: "BETHA", nome: "Betha – Criciúma/SC",        municipio: "Criciúma",        uf: "SC", baseUrl: "https://criciuma.e-gov.betha.com.br",        isActive: false },
  { plataforma: "BETHA", nome: "Betha – Lages/SC",           municipio: "Lages",           uf: "SC", baseUrl: "https://lages.e-gov.betha.com.br",           isActive: false },
  { plataforma: "BETHA", nome: "Betha – São José/SC",        municipio: "São José",        uf: "SC", baseUrl: "https://saojose.e-gov.betha.com.br",         isActive: false },
  { plataforma: "BETHA", nome: "Betha – Palhoça/SC",         municipio: "Palhoça",         uf: "SC", baseUrl: "https://palhoca.e-gov.betha.com.br",         isActive: false },
  { plataforma: "BETHA", nome: "Betha – Balneário Camboriú/SC", municipio: "Balneário Camboriú", uf: "SC", baseUrl: "https://balneariocamboriu.e-gov.betha.com.br", isActive: false },

  // Paraná
  { plataforma: "BETHA", nome: "Betha – Curitiba/PR",        municipio: "Curitiba",        uf: "PR", baseUrl: "https://curitiba.e-gov.betha.com.br",        isActive: false },
  { plataforma: "BETHA", nome: "Betha – Londrina/PR",        municipio: "Londrina",        uf: "PR", baseUrl: "https://londrina.e-gov.betha.com.br",        isActive: false },
  { plataforma: "BETHA", nome: "Betha – Maringá/PR",         municipio: "Maringá",         uf: "PR", baseUrl: "https://maringa.e-gov.betha.com.br",         isActive: false },
  { plataforma: "BETHA", nome: "Betha – Cascavel/PR",        municipio: "Cascavel",        uf: "PR", baseUrl: "https://cascavel.e-gov.betha.com.br",        isActive: false },
  { plataforma: "BETHA", nome: "Betha – Ponta Grossa/PR",    municipio: "Ponta Grossa",    uf: "PR", baseUrl: "https://pontagrossa.e-gov.betha.com.br",     isActive: false },
  { plataforma: "BETHA", nome: "Betha – Foz do Iguaçu/PR",  municipio: "Foz do Iguaçu",   uf: "PR", baseUrl: "https://foz.e-gov.betha.com.br",             isActive: false },

  // Rio Grande do Sul
  { plataforma: "BETHA", nome: "Betha – Caxias do Sul/RS",   municipio: "Caxias do Sul",   uf: "RS", baseUrl: "https://caxiasdosul.e-gov.betha.com.br",     isActive: false },
  { plataforma: "BETHA", nome: "Betha – Pelotas/RS",         municipio: "Pelotas",         uf: "RS", baseUrl: "https://pelotas.e-gov.betha.com.br",         isActive: false },
  { plataforma: "BETHA", nome: "Betha – Canoas/RS",          municipio: "Canoas",          uf: "RS", baseUrl: "https://canoas.e-gov.betha.com.br",          isActive: false },
  { plataforma: "BETHA", nome: "Betha – Santa Maria/RS",     municipio: "Santa Maria",     uf: "RS", baseUrl: "https://santamaria.e-gov.betha.com.br",      isActive: false },
  { plataforma: "BETHA", nome: "Betha – Passo Fundo/RS",     municipio: "Passo Fundo",     uf: "RS", baseUrl: "https://passofundo.e-gov.betha.com.br",      isActive: false },

  // Minas Gerais
  { plataforma: "BETHA", nome: "Betha – Uberlândia/MG",      municipio: "Uberlândia",      uf: "MG", baseUrl: "https://uberlandia.e-gov.betha.com.br",      isActive: false },
  { plataforma: "BETHA", nome: "Betha – Contagem/MG",        municipio: "Contagem",        uf: "MG", baseUrl: "https://contagem.e-gov.betha.com.br",        isActive: false },
  { plataforma: "BETHA", nome: "Betha – Juiz de Fora/MG",    municipio: "Juiz de Fora",    uf: "MG", baseUrl: "https://juizdefora.e-gov.betha.com.br",      isActive: false },

  // ══════════════════════════════════════════════════════════════════════════
  // BLL COMPRAS — principais municípios (codigoEntidade nas URLs)
  // O scraper BLL é nacional, mas cadastrar por UF permite filtro geográfico
  // ══════════════════════════════════════════════════════════════════════════

  // São Paulo
  { plataforma: "BLL", nome: "BLL – São Paulo/SP",           municipio: "São Paulo",       uf: "SP", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=100001", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Campinas/SP",            municipio: "Campinas",        uf: "SP", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=100002", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Guarulhos/SP",           municipio: "Guarulhos",       uf: "SP", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=100003", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Santo André/SP",         municipio: "Santo André",     uf: "SP", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=100004", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Ribeirão Preto/SP",      municipio: "Ribeirão Preto",  uf: "SP", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=100005", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Sorocaba/SP",            municipio: "Sorocaba",        uf: "SP", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=100006", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Mauá/SP",                municipio: "Mauá",            uf: "SP", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=100007", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Osasco/SP",              municipio: "Osasco",          uf: "SP", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=100008", isActive: true  },

  // Minas Gerais
  { plataforma: "BLL", nome: "BLL – Belo Horizonte/MG",      municipio: "Belo Horizonte",  uf: "MG", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=200001", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Uberlândia/MG",          municipio: "Uberlândia",      uf: "MG", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=200002", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Contagem/MG",            municipio: "Contagem",        uf: "MG", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=200003", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Juiz de Fora/MG",        municipio: "Juiz de Fora",    uf: "MG", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=200004", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Betim/MG",               municipio: "Betim",           uf: "MG", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=200005", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Montes Claros/MG",       municipio: "Montes Claros",   uf: "MG", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=200006", isActive: true  },

  // Rio de Janeiro
  { plataforma: "BLL", nome: "BLL – Rio de Janeiro/RJ",      municipio: "Rio de Janeiro",  uf: "RJ", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=300001", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Niterói/RJ",             municipio: "Niterói",         uf: "RJ", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=300002", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Nova Iguaçu/RJ",         municipio: "Nova Iguaçu",     uf: "RJ", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=300003", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Duque de Caxias/RJ",     municipio: "Duque de Caxias", uf: "RJ", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=300004", isActive: true  },

  // Rio Grande do Sul
  { plataforma: "BLL", nome: "BLL – Porto Alegre/RS",        municipio: "Porto Alegre",    uf: "RS", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=400001", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Caxias do Sul/RS",       municipio: "Caxias do Sul",   uf: "RS", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=400002", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Pelotas/RS",             municipio: "Pelotas",         uf: "RS", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=400003", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Canoas/RS",              municipio: "Canoas",          uf: "RS", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=400004", isActive: true  },

  // Paraná
  { plataforma: "BLL", nome: "BLL – Curitiba/PR",            municipio: "Curitiba",        uf: "PR", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=500001", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Londrina/PR",            municipio: "Londrina",        uf: "PR", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=500002", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Maringá/PR",             municipio: "Maringá",         uf: "PR", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=500003", isActive: true  },

  // Bahia
  { plataforma: "BLL", nome: "BLL – Salvador/BA",            municipio: "Salvador",        uf: "BA", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=600001", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Feira de Santana/BA",    municipio: "Feira de Santana",uf: "BA", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=600002", isActive: true  },

  // Pernambuco
  { plataforma: "BLL", nome: "BLL – Recife/PE",              municipio: "Recife",          uf: "PE", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=700001", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Caruaru/PE",             municipio: "Caruaru",         uf: "PE", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=700002", isActive: true  },

  // Ceará
  { plataforma: "BLL", nome: "BLL – Fortaleza/CE",           municipio: "Fortaleza",       uf: "CE", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=800001", isActive: true  },

  // Goiás
  { plataforma: "BLL", nome: "BLL – Goiânia/GO",             municipio: "Goiânia",         uf: "GO", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=900001", isActive: true  },
  { plataforma: "BLL", nome: "BLL – Aparecida de Goiânia/GO",municipio: "Aparecida de Goiânia", uf: "GO", baseUrl: "https://bllcompras.com/Home/Licitacoes?codigoEntidade=900002", isActive: true  },

  // ══════════════════════════════════════════════════════════════════════════
  // LICITAR DIGITAL — principais municípios (~400 portais nacionais)
  // URL padrão: https://www.licitardigital.com.br/{municipio-slug}
  // ══════════════════════════════════════════════════════════════════════════

  // São Paulo
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Jundiaí/SP",           municipio: "Jundiaí",           uf: "SP", baseUrl: "https://www.licitardigital.com.br/jundiai",           isActive: true },
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Bauru/SP",             municipio: "Bauru",             uf: "SP", baseUrl: "https://www.licitardigital.com.br/bauru",             isActive: true },
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – São Bernardo/SP",      municipio: "São Bernardo do Campo", uf: "SP", baseUrl: "https://www.licitardigital.com.br/saobernardodocampo", isActive: true },
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Piracicaba/SP",        municipio: "Piracicaba",        uf: "SP", baseUrl: "https://www.licitardigital.com.br/piracicaba",        isActive: true },
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Santos/SP",            municipio: "Santos",            uf: "SP", baseUrl: "https://www.licitardigital.com.br/santos",            isActive: true },
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – São José dos Campos/SP", municipio: "São José dos Campos", uf: "SP", baseUrl: "https://www.licitardigital.com.br/saojosedoscampos", isActive: true },
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Franca/SP",            municipio: "Franca",            uf: "SP", baseUrl: "https://www.licitardigital.com.br/franca",            isActive: true },
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Limeira/SP",           municipio: "Limeira",           uf: "SP", baseUrl: "https://www.licitardigital.com.br/limeira",           isActive: true },

  // Minas Gerais
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Ribeirão das Neves/MG", municipio: "Ribeirão das Neves", uf: "MG", baseUrl: "https://www.licitardigital.com.br/ribeiraodaneves", isActive: true },
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Uberaba/MG",           municipio: "Uberaba",           uf: "MG", baseUrl: "https://www.licitardigital.com.br/uberaba",           isActive: true },
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Governador Valadares/MG", municipio: "Governador Valadares", uf: "MG", baseUrl: "https://www.licitardigital.com.br/governadorvaladares", isActive: true },
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Ipatinga/MG",          municipio: "Ipatinga",          uf: "MG", baseUrl: "https://www.licitardigital.com.br/ipatinga",          isActive: true },

  // Goiás
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Anápolis/GO",          municipio: "Anápolis",          uf: "GO", baseUrl: "https://www.licitardigital.com.br/anapolis",          isActive: true },
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Rio Verde/GO",         municipio: "Rio Verde",         uf: "GO", baseUrl: "https://www.licitardigital.com.br/rioverde",          isActive: true },

  // Mato Grosso do Sul
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Campo Grande/MS",      municipio: "Campo Grande",      uf: "MS", baseUrl: "https://www.licitardigital.com.br/campogrande",      isActive: true },
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Dourados/MS",          municipio: "Dourados",          uf: "MS", baseUrl: "https://www.licitardigital.com.br/dourados",          isActive: true },

  // Pará
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Belém/PA",             municipio: "Belém",             uf: "PA", baseUrl: "https://www.licitardigital.com.br/belem",             isActive: true },
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Ananindeua/PA",        municipio: "Ananindeua",        uf: "PA", baseUrl: "https://www.licitardigital.com.br/ananindeua",        isActive: true },

  // Maranhão
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – São Luís/MA",          municipio: "São Luís",          uf: "MA", baseUrl: "https://www.licitardigital.com.br/saoluis",           isActive: true },
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Imperatriz/MA",        municipio: "Imperatriz",        uf: "MA", baseUrl: "https://www.licitardigital.com.br/imperatriz",        isActive: true },

  // Tocantins
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Palmas/TO",            municipio: "Palmas",            uf: "TO", baseUrl: "https://www.licitardigital.com.br/palmas",            isActive: true },

  // Rondônia
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Porto Velho/RO",       municipio: "Porto Velho",       uf: "RO", baseUrl: "https://www.licitardigital.com.br/portovelho",        isActive: true },

  // Mato Grosso
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Cuiabá/MT",            municipio: "Cuiabá",            uf: "MT", baseUrl: "https://www.licitardigital.com.br/cuiaba",            isActive: true },
  { plataforma: "LICITAR_DIGITAL", nome: "Licitar Digital – Várzea Grande/MT",     municipio: "Várzea Grande",     uf: "MT", baseUrl: "https://www.licitardigital.com.br/varzeagrande",      isActive: true },

  // ══════════════════════════════════════════════════════════════════════════
  // LICITANET — municípios selecionados (~300 portais nacionais)
  // O scraper Licitanet é nacional (um endpoint cobre todos)
  // Entradas por UF permitem filtro geográfico nos alertas
  // ══════════════════════════════════════════════════════════════════════════

  { plataforma: "LICITANET", nome: "Licitanet – Manaus/AM",             municipio: "Manaus",            uf: "AM", baseUrl: "https://www.licitanet.com.br", isActive: true },
  { plataforma: "LICITANET", nome: "Licitanet – Macapá/AP",             municipio: "Macapá",            uf: "AP", baseUrl: "https://www.licitanet.com.br", isActive: true },
  { plataforma: "LICITANET", nome: "Licitanet – Boa Vista/RR",          municipio: "Boa Vista",         uf: "RR", baseUrl: "https://www.licitanet.com.br", isActive: true },
  { plataforma: "LICITANET", nome: "Licitanet – Rio Branco/AC",         municipio: "Rio Branco",        uf: "AC", baseUrl: "https://www.licitanet.com.br", isActive: true },
  { plataforma: "LICITANET", nome: "Licitanet – Natal/RN",              municipio: "Natal",             uf: "RN", baseUrl: "https://www.licitanet.com.br", isActive: true },
  { plataforma: "LICITANET", nome: "Licitanet – João Pessoa/PB",        municipio: "João Pessoa",       uf: "PB", baseUrl: "https://www.licitanet.com.br", isActive: true },
  { plataforma: "LICITANET", nome: "Licitanet – Maceió/AL",             municipio: "Maceió",            uf: "AL", baseUrl: "https://www.licitanet.com.br", isActive: true },
  { plataforma: "LICITANET", nome: "Licitanet – Aracaju/SE",            municipio: "Aracaju",           uf: "SE", baseUrl: "https://www.licitanet.com.br", isActive: true },
  { plataforma: "LICITANET", nome: "Licitanet – Teresina/PI",           municipio: "Teresina",          uf: "PI", baseUrl: "https://www.licitanet.com.br", isActive: true },
  { plataforma: "LICITANET", nome: "Licitanet – Vitória/ES",            municipio: "Vitória",           uf: "ES", baseUrl: "https://www.licitanet.com.br", isActive: true },
  { plataforma: "LICITANET", nome: "Licitanet – Florianópolis/SC",      municipio: "Florianópolis",     uf: "SC", baseUrl: "https://www.licitanet.com.br", isActive: true },
  { plataforma: "LICITANET", nome: "Licitanet – Brasília/DF",           municipio: "Brasília",          uf: "DF", baseUrl: "https://www.licitanet.com.br", isActive: true },
]

async function seedTestUser() {
  const email = "e2e@controle.local"
  const password = "E2ETest@123"

  const existing = await prisma.user.findFirst({ where: { email } })
  if (existing) {
    console.log(`→ Usuário de teste já existe: ${email}`)
    return
  }

  const org = await prisma.organization.create({
    data: {
      name: "E2E Test Organization",
      slug: "e2e-test",
      plan: "PROFESSIONAL",
      status: "ACTIVE",
      maxUsers: 10,
    },
  })

  const hash = await bcrypt.hash(password, 10)
  await prisma.user.create({
    data: {
      email,
      name: "E2E Test User",
      password: hash,
      role: "ADMIN",
      isActive: true,
      organizationId: org.id,
      canViewBids: true,
      canCreateBids: true,
      canEditBids: true,
      canViewProposals: true,
      canCreateProposals: true,
      canEditProposals: true,
      canViewAtas: true,
      canCreateAtas: true,
      canEditAtas: true,
      canViewCommitments: true,
      canCreateCommitments: true,
      canEditCommitments: true,
      canAccessConfig: true,
      canManageUsers: true,
      canViewHomeBids: true,
      canViewHomeProposals: true,
      canViewHomeAtas: true,
      canViewHomeCommitments: true,
      canViewHomeExpiredAtas: true,
      canViewHomeExpiringSoonAtas: true,
      isSuperAdmin: true,
    },
  })

  console.log(`✓ Usuário de teste criado: ${email} / ${password}`)
}

async function main() {
  console.log("🌱 Iniciando seed...\n")

  // pulado em prod: seedTestUser

  let criados = 0
  let existentes = 0

  for (const portal of PORTAIS) {
    const existing = await prisma.portalScraperConfig.findFirst({
      where: { plataforma: portal.plataforma, baseUrl: portal.baseUrl },
    })

    if (existing) {
      console.log(`→ Já existe: ${portal.nome}`)
      existentes++
    } else {
      await prisma.portalScraperConfig.create({ data: portal })
      console.log(`✓ Criado: ${portal.nome}${portal.isActive ? "" : " (inativo — verifique a URL)"}`)
      criados++
    }
  }

  console.log(`\n✅ Seed concluído: ${criados} criado(s), ${existentes} já existia(m)`)
  console.log("\n📌 Portais marcados como inativos precisam ter a URL verificada.")
  console.log("   Acesse /admin/portais para ativar após confirmar as URLs.\n")
}

main()
  .catch((e) => {
    console.error("❌ Erro no seed:", e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })

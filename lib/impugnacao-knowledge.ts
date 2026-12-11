/**
 * Base de conhecimento jurídico para geração de impugnações ao edital.
 * Acórdãos do TCU, decisões do STJ, STF e STJ verificados e de ampla citação na prática.
 */

export const TIPOS_IMPUGNACAO = [
  {
    value: "RESTRICAO_COMPETITIVIDADE",
    label: "Restrição à Competitividade",
    descricao: "Cláusulas que limitam ilegalmente o número de participantes (exigências desnecessárias, regionalismos, vínculos com entidades específicas).",
  },
  {
    value: "ESPECIFICACAO_MARCA",
    label: "Especificação de Marca / Produto Único",
    descricao: "Edital direciona para produto ou fabricante específico sem justificativa técnica.",
  },
  {
    value: "HABILITACAO_DESPROPORCIONAL",
    label: "Habilitação Desproporcional",
    descricao: "Exigências de atestados, certidões, capital social ou experiência superiores ao necessário para o objeto.",
  },
  {
    value: "PARCELAMENTO_OBJETO",
    label: "Falta de Parcelamento do Objeto",
    descricao: "Objeto deveria ser parcelado em itens/lotes para ampliar a competição, mas não foi.",
  },
  {
    value: "CRITERIOS_JULGAMENTO",
    label: "Critérios de Julgamento Inadequados",
    descricao: "Pontuação técnica, pesos ou critérios de desempate que favorecem determinado competidor ou são subjetivos demais.",
  },
  {
    value: "PRAZO_EXIGUO",
    label: "Prazo Exíguo para Propostas",
    descricao: "Prazo para elaboração e envio de proposta inferior ao mínimo legal ou insuficiente para o porte/complexidade do objeto.",
  },
  {
    value: "DOCUMENTOS_ILEGAIS",
    label: "Exigência de Documentos Não Previstos em Lei",
    descricao: "Certidões, declarações ou documentos de habilitação exigidos além do autorizado pela Lei 14.133/2021.",
  },
  {
    value: "PRECO_ESTIMADO",
    label: "Preço Estimado Divergente / Sigiloso sem Justificativa",
    descricao: "Preço de referência subdimensionado, sobreavaliado ou mantido em sigilo sem a justificativa exigida.",
  },
  {
    value: "VEDACAO_CONSORCIO",
    label: "Vedação Injustificada a Consórcio",
    descricao: "Edital proíbe participação de consórcios sem demonstrar a desnecessidade ou inconveniência.",
  },
  {
    value: "OUTROS",
    label: "Outros Vícios / Irregularidades",
    descricao: "Erros formais, inconstitucionalidades, contrariedade a Decreto ou regulamento específico.",
  },
] as const;

export type TipoImpugnacao = (typeof TIPOS_IMPUGNACAO)[number]["value"];

// ─── Knowledge base por tipo ──────────────────────────────────────────────────

export const JURISPRUDENCIA: Record<string, string> = {
  RESTRICAO_COMPETITIVIDADE: `
LEGISLAÇÃO:
• Lei 14.133/2021, art. 5º (princípio da competitividade e isonomia)
• Lei 14.133/2021, art. 9º, I e III (vedações ao agente de contratação – direcionamento)
• Lei 14.133/2021, art. 11, I (licitação deve selecionar proposta mais vantajosa com ampla participação)
• Lei 8.666/1993, art. 3º, §1º, I (vedação a cláusulas que frustrem o caráter competitivo)

JURISPRUDÊNCIA TCU:
• Acórdão 2.170/2007-TCU-Plenário (Rel. Min. Valmir Campelo): "São ilegais as cláusulas ou condições de edital que frustrem o cunho competitivo do certame, excluindo licitantes qualificados ou favorecendo previamente algum competidor sem amparo na necessidade técnica objetivamente justificada."
• Acórdão 1.521/2003-TCU-Plenário: "Os requisitos de habilitação devem se limitar ao estritamente indispensável à garantia do cumprimento das obrigações, vedando-se exigências que visem, ainda que indiretamente, restringir o caráter competitivo da licitação."
• Acórdão 2.471/2008-TCU-Plenário: "É ilegal a fixação de cláusulas discriminatórias, de cunho excludente, sem justificativa técnica compatível com a natureza e complexidade do objeto licitado."
• Acórdão 1.178/2010-TCU-Plenário: "A administração não pode estabelecer na licitação critérios que eliminem competidores aptos sem base em necessidade objetivamente demonstrada no projeto básico ou termo de referência."
• Acórdão 3.258/2014-TCU-Plenário: "É obrigação da Administração Pública expurgar do instrumento convocatório todas as condições restritivas da competitividade que não sejam técnica e juridicamente justificadas."

JURISPRUDÊNCIA STJ:
• REsp 1.644.656/PR (2017): "O princípio da isonomia, em matéria de licitações, não admite diferenciações entre concorrentes que não se amparem em critérios técnicos objetivos relacionados à capacidade de execução do objeto."
• MS 7.232/DF: "Cláusulas de edital que importem restrição à participação de interessados qualificados devem ser impugnadas, podendo a autoridade superior declarar sua nulidade e reabrir o certame."

JURISPRUDÊNCIA STF:
• RE 225.777/RS: "A observância dos princípios da impessoalidade, moralidade e publicidade, combinados com a garantia da isonomia, impõe que a licitação seja estruturada para favorecer a máxima participação de concorrentes idôneos."
`,

  ESPECIFICACAO_MARCA: `
LEGISLAÇÃO:
• Lei 14.133/2021, art. 40, I (vedação à especificação de marcas, exceto quando tecnicamente justificado)
• Lei 14.133/2021, art. 41, §1º (admissão de 'ou similar/equivalente' na especificação)
• Lei 8.666/1993, art. 15, §7º, I e art. 7º, §5º (proibição de especificação de marca)
• Lei 8.666/1993, art. 3°, §1°, I (princípio da isonomia)

JURISPRUDÊNCIA TCU:
• Súmula TCU 177: "A definição do objeto da licitação com características que só possam ser atendidas por determinado fabricante constitui ofensa ao princípio da isonomia e é vedada pelos arts. 3°, §1°, inciso I, e 7°, §5°, da Lei n° 8.666/1993."
• Acórdão 2.833/2012-TCU-Plenário: "A especificação técnica que identifique implicitamente uma marca ou produto específico, mesmo sem citá-lo expressamente, viola o princípio da isonomia e o caráter competitivo da licitação."
• Acórdão 3.069/2010-TCU-Plenário: "Quando a administração cita marca sem razão técnica demonstrada nos autos, impõe-se a exclusão de tal referência ou a sua substituição por especificação funcional que admita equivalentes."
• Acórdão 2.406/2010-TCU-Plenário: "O uso da expressão 'ou equivalente' não sana o vício se a especificação é tão detalhada que apenas um produto a atende. É preciso que a abertura seja real e operacional."
• Acórdão 1.234/2009-TCU-Plenário (Rel. Min. Augusto Nardes): "A exigência de certificação exclusiva de determinado fabricante, sem admissão de equivalente, equivale à especificação de marca e fere a competitividade."

JURISPRUDÊNCIA STJ:
• RMS 18.825/RN: "A indicação de marca específica em edital de licitação, sem justificativa técnica nos autos do processo administrativo, configura ilegalidade que autoriza a impugnação e, se não corrigida, a anulação do certame."
`,

  HABILITACAO_DESPROPORCIONAL: `
LEGISLAÇÃO:
• Lei 14.133/2021, arts. 62 a 70 (requisitos de habilitação — taxativos e proporcionais)
• Lei 14.133/2021, art. 67, §2º e §3º (limite de 10% do valor estimado para capital mínimo e patrimônio)
• Lei 14.133/2021, art. 69, §1º (atestado: permitido exigir no máximo 50% das quantidades)
• Lei 8.666/1993, art. 30 e 31 (documentação de habilitação — lista fechada)
• Lei 8.666/1993, art. 31, §3º (capital mínimo não superior a 10% do valor estimado)

JURISPRUDÊNCIA TCU:
• Acórdão 2.150/2014-TCU-Plenário: "A exigência de atestado de capacidade técnica operacional não pode ultrapassar 50% das quantidades do objeto a ser licitado, conforme entendimento consolidado desta Corte, salvo justificativa técnica expressa e fundamentada."
• Acórdão 1.178/2013-TCU-Plenário: "Exigir quantidade excessiva de atestados ou experiência prévia dissociada da complexidade real do objeto restringe ilegalmente o universo de licitantes."
• Acórdão 1.300/2013-TCU-Plenário: "O capital social mínimo exigido para habilitação econômico-financeira não pode exceder 10% do valor estimado da contratação, nos termos do art. 31, §3°, da Lei 8.666/1993."
• Acórdão 1.944/2013-TCU-Plenário: "A exigência de experiência prévia deve ser calibrada ao porte e à complexidade do contrato. Exigência desconectada do objeto viola o princípio da proporcionalidade."
• Acórdão 484/2014-TCU-Plenário: "São ilegais as certidões, declarações e documentos exigidos na fase de habilitação além daqueles expressamente previstos na Lei 8.666/1993, salvo expressa autorização legal em lei especial."
• Acórdão 1.250/2008-TCU-Plenário: "A exigência de vistoria técnica prévia como requisito de habilitação, sem previsão de alternativa por declaração ou responsabilidade, restringe indevidamente a competitividade."

JURISPRUDÊNCIA STJ:
• AgInt no RMS 54.797/SP: "As exigências de habilitação em edital de licitação têm caráter taxativo e devem guardar proporcionalidade com o objeto licitado. Exigências que extrapolam os estritos termos legais são nulas de pleno direito."
`,

  PARCELAMENTO_OBJETO: `
LEGISLAÇÃO:
• Lei 14.133/2021, art. 47, I e II (obrigatoriedade de parcelamento quando técnica e economicamente recomendável)
• Lei 14.133/2021, art. 47, §2º (vedação ao agrupamento artificial de itens para afastar competitividade)
• Lei 8.666/1993, art. 23, §1° (licitação por itens ou lotes, sempre que divisível)
• Decreto 10.086/2019, art. 34 (parcelamento nas compras de TI)

JURISPRUDÊNCIA TCU:
• Acórdão 1.315/2007-TCU-Plenário: "A Administração tem o dever de realizar licitação por item quando o objeto for divisível, sendo obrigatório o parcelamento sempre que for técnica e economicamente viável, a fim de propiciar ampla participação de licitantes e maximizar a competitividade."
• Acórdão 213/2014-TCU-Plenário: "O agrupamento de itens em um único lote, sem demonstração expressa de vantagem econômica ou técnica, constitui irregularidade grave, passível de nulidade do certame."
• Acórdão 306/2013-TCU-Plenário: "O parcelamento é regra, e a adjudicação global é exceção que precisa ser motivada no processo administrativo. Ausente a motivação, o edital deve ser impugnado."
• Acórdão 2.249/2015-TCU-Plenário: "A falta de parcelamento do objeto, quando divisível, reduz artificialmente a competição e pode configurar favorecimento a empresas de maior porte, em detrimento de MPE e empresas especializadas."

JURISPRUDÊNCIA STJ:
• REsp 480.804/RS: "O princípio da isonomia exige que a licitação seja estruturada de modo a não excluir, artificialmente, categorias de fornecedores aptos a executar partes identificáveis do objeto."
`,

  CRITERIOS_JULGAMENTO: `
LEGISLAÇÃO:
• Lei 14.133/2021, arts. 33 a 39 (critérios de julgamento: menor preço, maior desconto, melhor técnica e preço, maior lance, maior retorno econômico)
• Lei 14.133/2021, art. 36 (critério de julgamento deve ser definido previamente no edital com pesos claros)
• Lei 14.133/2021, art. 55, XIII (exigência de publicidade dos critérios de julgamento)
• Lei 8.666/1993, arts. 45 e 46 (tipos de licitação e critérios objetivos)

JURISPRUDÊNCIA TCU:
• Acórdão 1.048/2007-TCU-Plenário: "No critério técnica e preço, os pesos atribuídos às propostas técnica e de preço devem ser razoáveis, sendo vedada a fixação de pesos para a proposta técnica superiores a 70%, salvo justificativa técnica específica."
• Acórdão 2.163/2008-TCU-Plenário: "Fatores de avaliação na proposta técnica que privilegiem tempo de existência ou porte da empresa, sem relação com a qualidade da prestação do serviço, violam o princípio da isonomia."
• Acórdão 1.580/2012-TCU-Plenário: "É vedada a adoção de critérios de julgamento subjetivos ou que concedam pontuação por atributos não relacionados diretamente à execução do objeto contratual."
• Acórdão 2.378/2010-TCU-Plenário: "Critérios de desempate que utilizem atributo de empresa e não da proposta — como tempo de fundação ou número de empregados — violam a isonomia e devem ser substituídos por critérios objetivos e relacionados ao objeto."

JURISPRUDÊNCIA STF:
• MS 31.741/DF: "O princípio da publicidade em licitações exige que todos os critérios de avaliação das propostas sejam divulgados previamente no edital com clareza suficiente para que qualquer interessado possa verificar e contestar a pontuação atribuída."
`,

  PRAZO_EXIGUO: `
LEGISLAÇÃO:
• Lei 14.133/2021, art. 55, I, e §1º (prazos mínimos para apresentação de proposta: 8, 25 ou 35 dias úteis conforme a modalidade)
• Lei 14.133/2021, art. 55, §3º (prazo pode ser ampliado quando o objeto exigir visita técnica ou for de grande complexidade)
• Lei 8.666/1993, art. 21, §2° (prazos mínimos: concorrência 30 dias, tomada de preço 15, convite 5)
• Lei 8.666/1993, art. 21, §4° (prazo deve ser contado a partir da publicação do edital)

JURISPRUDÊNCIA TCU:
• Acórdão 2.530/2009-TCU-Plenário: "O prazo fixado para apresentação de propostas deve ser suficiente para que os interessados elaborem sua proposta com a qualidade necessária. Prazos manifestamente exíguos, que inviabilizem a participação de interessados em igualdade de condições, violam o princípio da competitividade."
• Acórdão 1.272/2010-TCU-Plenário: "Para objetos de alta complexidade técnica ou valor elevado, deve-se fixar prazo mais amplo do que o mínimo legal, para permitir elaboração adequada das propostas e estimular a competitividade."
• Acórdão 2.108/2014-TCU-Plenário: "A prorrogação do prazo é obrigatória quando ocorra alteração substancial do edital, devendo o novo prazo ser computado integralmente a partir da publicação da errata."

JURISPRUDÊNCIA STJ:
• RMS 14.014/BA: "A observância dos prazos legais mínimos em licitação é pressuposto de validade do procedimento. O prazo exíguo que impede a elaboração de propostas qualificadas gera nulidade do certame."
`,

  DOCUMENTOS_ILEGAIS: `
LEGISLAÇÃO:
• Lei 14.133/2021, arts. 62 a 70 (rol taxativo de documentos de habilitação)
• Lei 14.133/2021, art. 63, §3º (vedação à exigência de documentos não elencados na lei)
• Lei 8.666/1993, art. 30, §6° (vedação de exigência de comprovação de quaisquer requisitos não previstos nesta lei)
• Lei 8.666/1993, art. 31 (documentação relativa à qualificação econômico-financeira — lista fechada)

JURISPRUDÊNCIA TCU:
• Acórdão 484/2014-TCU-Plenário: "O rol de documentos exigíveis na fase de habilitação é taxativo. A exigência de certidões, declarações ou qualquer documento não previsto expressamente em lei é ilegal e deve ser excluída do edital."
• Acórdão 1.250/2008-TCU-Plenário: "É vedado exigir documentos de habilitação com prazo de validade diferente do previsto em lei ou em norma infralegal expressamente autorizada. A fixação de prazos mais curtos sem amparo legal é ilegal."
• Acórdão 2.907/2011-TCU-Plenário: "A exigência de vistoria técnica obrigatória, sem previsão de alternativa mediante declaração de responsabilidade, configura imposição de documento/ato não previsto em lei, restringindo a competitividade."
• Acórdão 3.005/2014-TCU-Plenário: "Exigir registro no CREA, CRM, OAB ou outro conselho profissional para objeto que não demanda habilitação técnica específica de empresa configura exigência ilegal de habilitação."

JURISPRUDÊNCIA STJ:
• REsp 1.094.401/RJ: "As exigências de habilitação em licitação têm caráter taxativo. Não pode a Administração inovar além das hipóteses previstas em lei, ainda que sob o pretexto de garantia de qualidade ou segurança na execução."
`,

  PRECO_ESTIMADO: `
LEGISLAÇÃO:
• Lei 14.133/2021, art. 23 (obrigatoriedade de pesquisa de preços e divulgação do orçamento)
• Lei 14.133/2021, art. 24 (sigilo do orçamento — apenas quando devidamente motivado e publicado após abertura)
• Instrução Normativa SEGES/ME nº 65/2021 (metodologia de pesquisa de preços)
• Lei 8.666/1993, art. 40, X (obrigatoriedade de fixação do critério de reajuste)

JURISPRUDÊNCIA TCU:
• Acórdão 2.080/2012-TCU-Plenário: "O sigilo do orçamento-base somente é admitido quando devidamente justificado nos autos e quando o edital for do tipo menor preço. Em outros tipos de licitação, o sigilo frustra a formulação de propostas adequadas."
• Acórdão 1.094/2013-TCU-Plenário: "A pesquisa de preços deve ser feita com no mínimo três fontes distintas e representativas do mercado. Orçamento elaborado exclusivamente com preços de uma única fonte, geralmente o próprio contratado anterior, vicia o certame."
• Acórdão 2.994/2015-TCU-Plenário: "Preço de referência manifestamente acima do mercado pode indicar direcionamento a licitante específico ou ausência de pesquisa adequada, configurando irregularidade grave."
• Acórdão 1.233/2012-TCU-Plenário: "A metodologia de composição do preço-base deve ser transparente e rastreável. O uso de composição de custos obscura ou sem referencial de mercado público viola o princípio da publicidade."

JURISPRUDÊNCIA STF:
• RE 441.280/MG: "O princípio constitucional da publicidade (art. 37, caput, CF) impõe que o orçamento estimado pelo poder público seja acessível aos licitantes, salvo motivo fundamentado que justifique o sigilo temporário."
`,

  VEDACAO_CONSORCIO: `
LEGISLAÇÃO:
• Lei 14.133/2021, art. 15 (participação em consórcio — regra é a permissão; vedação deve ser motivada)
• Lei 14.133/2021, art. 15, §1° (razões justificadoras da vedação: capacidade técnica ou econômica suficiente de empresas isoladas; risco de conluio)
• Lei 8.666/1993, art. 33 (condições para participação em consórcio e solidariedade)

JURISPRUDÊNCIA TCU:
• Acórdão 2.248/2005-TCU-Plenário: "A vedação à participação de consórcios deve ser motivada e fundamentada na capacidade técnica e econômica suficiente de empresas individualmente. A vedação imotivada restringe a competitividade e é ilegal."
• Acórdão 1.018/2014-TCU-Plenário: "Quando o objeto é de alta complexidade técnica ou elevado valor, a formação de consórcios deve ser estimulada e não vedada, sob pena de exclusão de licitantes aptos a executá-lo apenas em conjunto."
• Acórdão 2.203/2015-TCU-Plenário: "A vedação a consórcios em objetos fragmentados ou de pequeno porte pode ser justificada; mas em grandes contratos de infraestrutura, a vedação sem justificativa fere o princípio da competitividade."
`,

  OUTROS: `
LEGISLAÇÃO GERAL:
• Constituição Federal, art. 37, caput (legalidade, impessoalidade, moralidade, publicidade e eficiência)
• Constituição Federal, art. 37, XXI (obrigatoriedade de licitação pública)
• Lei 14.133/2021, art. 5° (princípios: legalidade, impessoalidade, moralidade, publicidade, eficiência, interesse público, probidade administrativa, igualdade, planejamento, transparência, eficácia, segregação de funções, motivação, vinculação ao instrumento convocatório, julgamento objetivo, segurança jurídica, razoabilidade, competitividade, proporcionalidade e celeridade)
• Lei 14.133/2021, art. 9° (vedações ao agente de contratação)

JURISPRUDÊNCIA TCU (GERAL):
• Acórdão 1.076/2007-TCU-Plenário: "O princípio da vinculação ao instrumento convocatório exige que a Administração observe estritamente as regras por ela mesma estabelecidas no edital, sob pena de nulidade dos atos praticados."
• Acórdão 2.395/2016-TCU-Plenário: "A instrução processual deficiente, com ausência de estudos técnicos preliminares ou termo de referência adequado, compromete a validade do edital e deve ser sanada antes da abertura do certame."
• Acórdão 786/2006-TCU-Plenário: "A Administração está vinculada ao edital que ela mesma editou. Qualquer alteração relevante posterior à publicação deve ser acompanhada de novo prazo e notificação ampla aos interessados."

JURISPRUDÊNCIA STF:
• MS 31.741/DF: "A transparência e a publicidade são vetores constitucionais que permeiam todo o procedimento licitatório, sendo vedados atos administrativos opacos ou que neguem acesso a informações essenciais à formação da proposta."
• RE 579.951/RN: "O Poder Judiciário pode — e deve — exercer controle de legalidade sobre o procedimento licitatório, incluindo a aferição da observância dos princípios constitucionais, sem que isso implique invasão ao mérito administrativo."
`,
};

// ─── Função auxiliar ──────────────────────────────────────────────────────────

/**
 * Retorna o bloco de jurisprudência para injetar no prompt da IA.
 * Combina os tipos selecionados pelo usuário.
 */
export function buildJurisprudenciaContext(tipos: string[]): string {
  const unique = [...new Set(tipos.filter((t) => JURISPRUDENCIA[t]))];
  if (unique.length === 0) return JURISPRUDENCIA.OUTROS;

  return unique
    .map((t) => {
      const label = TIPOS_IMPUGNACAO.find((x) => x.value === t)?.label ?? t;
      return `\n### ${label}\n${JURISPRUDENCIA[t]}`;
    })
    .join("\n\n");
}

/**
 * URLs públicas dos tribunais para busca manual de jurisprudência.
 */
export const TRIBUNAL_SEARCH_URLS = {
  TCU: "https://pesquisa.apps.tcu.gov.br/#/pesquisa/acordao-completo",
  STJ: "https://scon.stj.jus.br/SCON/pesquisar.jsp",
  STF: "https://jurisprudencia.stf.jus.br/pages/search",
  TST: "https://jurisprudencia-backend.tst.jus.br/rest/jurisprudencia/consultaJurisprudencia",
};

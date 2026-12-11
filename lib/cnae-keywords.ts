/**
 * cnae-keywords.ts
 *
 * Dicionário CNAE → keywords de produtos/serviços.
 *
 * O CNAE é a base de todo o contexto do fornecedor:
 *  - Define o que a empresa vende
 *  - Define quais editais e PCA buscar
 *  - Define quais keywords monitorar
 *
 * Uso:
 *   import { getCnaeKeywords } from "@/lib/cnae-keywords";
 *   const kws = getCnaeKeywords("4751201");
 *   // → ["informática", "computador", "notebook", "impressora", ...]
 *
 * Fallback: se o CNAE não estiver no dicionário, usa a divisão (2 primeiros
 * dígitos) para retornar keywords genéricas do setor.
 */

import { isKeywordJunk } from "@/lib/keyword-stopwords";

// ── Dicionário por CLASSE CNAE (4 dígitos) ────────────────────────────────────
// Fonte: CNAE 2.0 (IBGE) — classes mais comuns em licitações públicas
const CNAE_CLASS_KEYWORDS: Record<string, string[]> = {
  // ── 4751 — Comércio varejista de equipamentos de informática ────────────────
  "4751": [
    "informática", "computador", "notebook", "desktop", "monitor",
    "impressora", "toner", "cartucho", "scanner", "teclado", "mouse",
    "switch", "access point", "roteador", "cabo de rede", "cabo UTP",
    "SSD", "HD", "memória", "fonte", "nobreak", "servidor", "rack",
    "tablet", "smartphone", "TV", "telefone", "webcam", "headset",
    "papelaria técnica", "suprimento de informática", "periférico",
    "cabo HDMI", "cabo VGA", "cabo USB", "adaptador", "hub USB",
    "leitor código de barras", "impressora térmica", "etiqueta",
  ],
  // ── 4752 — Comércio varejista de equipamentos de telecomunicações ───────────
  "4752": [
    "telefone", "smartphone", "celular", "telecom", "central telefônica",
    "ramal", "antena", "repetidor", "radio", "walkie talkie",
    "cabo coaxial", "conector", "splitter", "amplificador de sinal",
  ],
  // ── 4753 — Comércio varejista de móveis e equipamentos de escritório ────────
  "4753": [
    "mobiliário", "cadeira", "mesa", "armário", "arquivo",
    "estante", "gaveta", "balcão", "biombo", "sofá", "poltrona",
    "equipamento de escritório", "calculadora", "fragmentadora",
    "gaveteiro", "mesa de reunião", "estação de trabalho",
  ],
  // ── 4754 — Comércio varejista de eletrodomésticos ──────────────────────────
  "4754": [
    "eletrodoméstico", "geladeira", "freezer", "fogão", "forno",
    "micro-ondas", "lava roupas", "secadora", "lava louça",
    "ar condicionado", "ventilador", "purificador", "bebedouro",
    "liquidificador", "batedeira", "cafeteira", "sanduicheira",
  ],
  // ── 4755 — Comércio varejista de cosméticos ────────────────────────────────
  "4755": [
    "cosmético", "higiene", "perfume", "sabonete", "shampoo",
    "creme", "loção", "produto de higiene", "produto de beleza",
  ],
  // ── 4756 — Comércio varejista de vidros ────────────────────────────────────
  "4756": [
    "vidro", "espelho", "vidraça", "box", "janela de vidro",
    "porta de vidro", "temperado", "laminado",
  ],
  // ── 4757 — Comércio varejista de ferragens ─────────────────────────────────
  "4757": [
    "ferragem", "ferramenta", "martelo", "chave de fenda", "alicate",
    "serrote", "furadeira", "parafuso", "prego", "porca", "arruela",
    "dobradiça", "fechadura", "cadeado", "corrente",
  ],
  // ── 4721 — Comércio varejista de produtos alimentícios ─────────────────────
  "4721": [
    "alimento", "genero alimenticio", "merenda", "cesta básica",
    "arroz", "feijão", "farinha", "açúcar", "óleo", "sal",
    "café", "leite", "biscoito", "macarrão", "molho",
  ],
  // ── 4723 — Comércio varejista de bebidas ───────────────────────────────────
  "4723": [
    "bebida", "água mineral", "suco", "refrigerante", "cerveja",
    "vinho", "destilado", "isotônico",
  ],
  // ── 4724 — Comércio varejista de carne ─────────────────────────────────────
  "4724": [
    "carne", "frango", "boi", "suíno", "peixe", "linguiça",
    "fruto do mar", "pescado", "produto cárneo",
  ],
  // ── 4731 — Comércio varejista de combustível ───────────────────────────────
  "4731": [
    "combustível", "gasolina", "etanol", "diesel", "lubrificante",
  ],
  // ── 4732 — Comércio varejista de gás ───────────────────────────────────────
  "4732": [
    "gás", "GLP", "botijão", "gás de cozinha",
  ],
  // ── 4741 — Comércio varejista de tintas ────────────────────────────────────
  "4741": [
    "tinta", "verniz", "esmalte", "massa", "selador", "corante",
    "pincel", "rolo", "bandeja de pintura", "lixo",
  ],
  // ── 4742 — Comércio varejista de material elétrico ─────────────────────────
  "4742": [
    "material elétrico", "lâmpada", "luminária", "fio", "cabo elétrico",
    "disjuntor", "tomada", "interruptor", "quadro de distribuição",
    "fita isolante", "extensão", "filtro de linha",
  ],
  // ── 4743 — Comércio varejista de material de construção ────────────────────
  "4743": [
    "material de construção", "cimento", "areia", "brita", "cal",
    "tijolo", "bloco", "telha", "cano", "tubo PVC", "registro",
    "caixa d'água", "ralo", "sifão", "argamassa", "gesso",
  ],
  // ── 4744 — Comércio varejista de ferragens e madeiras ──────────────────────
  "4744": [
    "madeira", "compensado", "MDF", "aglomerado", "porta",
    "janela", "forro", "sarrafo", "tábua", "viga",
  ],
  // ── 4745 — Comércio varejista de material hospitalar ───────────────────────
  "4745": [
    "material hospitalar", "material médico", "equipamento médico",
    "medicamento", "insumo farmacêutico", "soro", "seringa",
    "luva", "máscara", "curativo", "cateter", "correlato de saúde",
  ],
  // ── 4761 — Comércio varejista de livros ────────────────────────────────────
  "4761": [
    "livro", "apostila", "material didático", "material escolar",
    "caderno", "lápis", "caneta", "borracha", "régua",
  ],
  // ── 4762 — Comércio varejista de jornais e revistas ────────────────────────
  "4762": [
    "jornal", "revista", "publicação", "assinatura",
  ],
  // ── 4763 — Comércio varejista de papelaria ─────────────────────────────────
  "4763": [
    "papelaria", "papel", "sulfite", "envelope", "pasta",
    "grampeador", "perfurador", "clipe", "grampo", "etiqueta",
    "bloco de notas", "carimbo", "cola", "fita adesiva",
  ],
  // ── 4771 — Comércio varejista de produtos farmacêuticos ────────────────────
  "4771": [
    "medicamento", "farmácia", "produto farmacêutico", "remédio",
    "antibiótico", "analgésico", "vacina", "insumo farmacêutico",
  ],
  // ── 4772 — Comércio varejista de cosméticos e higiene ──────────────────────
  "4772": [
    "cosmético", "higiene pessoal", "sabonete", "shampoo",
    "creme dental", "papel higiênico", "fralda", "absorvente",
  ],
  // ── 4773 — Comércio varejista de artigos médicos ───────────────────────────
  "4773": [
    "óculos", "lente", "aparelho auditivo", "equipamento ortopédico",
    "prótese", "cadeira de rodas", "muleta", "andador",
  ],
  // ── 4781 — Comércio varejista de artigos usados ────────────────────────────
  "4781": [
    "artigo usado", "usado", "seminovo",
  ],
  // ── 4782 — Comércio varejista de produtos de higiene doméstica ─────────────
  "4782": [
    "produto de limpeza", "detergente", "sabão", "amaciante",
    "desinfetante", "água sanitária", "material de limpeza",
  ],
  // ── 4783 — Comércio varejista de artigos de armarinho ──────────────────────
  "4783": [
    "armarinho", "linha", "agulha", "botão", "zíper", "tecido",
    "fita", "renda", "patchwork",
  ],
  // ── 4784 — Comércio varejista de carnes ────────────────────────────────────
  "4784": [
    "carne", "frango", "peixe", "linguiça", "produto cárneo",
  ],
  // ── 4785 — Comércio varejista de hortifruti ────────────────────────────────
  "4785": [
    "hortifruti", "fruta", "legume", "verdura", "hortaliça",
    "produto orgânico",
  ],
  // ── 4786 — Comércio varejista de flores ────────────────────────────────────
  "4786": [
    "flor", "planta", "arranjo", "vaso", "buquê",
  ],
  // ── 4787 — Comércio varejista de animais vivos ─────────────────────────────
  "4787": [
    "animal", "pet", "ração", "acessório pet", "veterinário",
  ],
  // ── 4789 — Comércio varejista de outros produtos ───────────────────────────
  "4789": [
    "produto diverso", "artigo diverso",
  ],

  // ── Atacado de alimentos (462x/463x) — classes ausentes geravam fallback ──
  // genérico de divisão ("atacado", "distribuição") que casava tudo errado.
  "4620": ["semente", "grão", "insumo agrícola", "animal vivo", "matéria-prima"],
  "4631": ["leite", "laticínio", "queijo", "iogurte", "manteiga", "creme de leite"],
  "4632": ["cereal", "arroz", "feijão", "farinha", "grão", "açúcar", "café", "óleo", "fubá", "milho"],
  "4633": ["hortifruti", "fruta", "legume", "verdura", "hortaliça", "ovo"],
  "4634": ["carne", "frango", "peixe", "produto cárneo", "embutido", "pescado", "linguiça"],
  "4635": ["bebida", "água mineral", "refrigerante", "suco", "cerveja", "vinho"],
  "4636": ["cigarro", "fumo", "tabaco"],
  "4637": ["alimento", "gênero alimentício", "merenda", "cesta básica", "mercearia", "enlatado"],
  "4639": ["alimento", "gênero alimentício", "mercearia", "merenda", "mantimento"],
  "4693": ["alimento", "mercearia", "produto diverso", "gênero alimentício"],

  // ── Atacado (46xx) — keywords genéricas por divisão ─────────────────────────
  "4641": ["material de construção", "cimento", "areia", "tijolo", "telha"],
  "4642": ["material elétrico", "lâmpada", "fio", "cabo", "disjuntor"],
  "4643": ["tinta", "verniz", "esmalte", "massa"],
  "4644": ["medicamento", "material hospitalar", "insumo farmacêutico", "correlato de saúde"],
  "4645": ["material hospitalar", "insumo médico", "instrumento cirúrgico", "equipamento médico", "prótese", "ortopedia", "material odontológico", "luva", "seringa", "gaze", "curativo", "avental hospitalar"],
  "4646": ["eletrodoméstico", "equipamento de áudio", "equipamento de vídeo", "TV"],
  "4647": ["mobiliário", "cadeira", "mesa", "armário", "colchão"],
  "4648": ["artigo de papelaria", "papel", "envelope", "material de escritório"],
  "4649": ["material de limpeza", "detergente", "sabão", "produto de higiene"],
  "4651": ["computador", "equipamento de informática", "suprimento de informática"],
  "4652": ["equipamento eletrônico", "componente eletrônico", "circuitos"],
  "4653": ["equipamento de telecom", "telefone", "central telefônica"],
  "4654": ["equipamento de áudio", "equipamento de vídeo", "TV", "som"],
  "4655": ["equipamento médico", "equipamento hospitalar", "aparelho médico"],
  "4656": ["equipamento de medição", "instrumento de precisão"],
  "4657": ["equipamento de energia", "gerador", "transformador"],
  "4658": ["máquina", "equipamento industrial"],
  "4659": ["máquina agrícola", "trator", "implemento agrícola"],
  "4661": ["material elétrico", "cabo", "fio", "conector"],
  "4662": ["material de construção", "cimento", "areia", "brita"],
  "4663": ["material hidráulico", "cano", "tubo", "registro", "válvula"],
  "4664": ["hospitalar", "odonto", "endodontia", "material hospitalar", "equipamento médico", "material odontológico", "instrumental cirúrgico", "autoclave", "insumo hospitalar"],
  "4671": ["madeira", "compensado", "MDF"],
  "4672": ["material de construção", "tijolo", "telha", "bloco"],
  "4673": ["cimento", "cal", "argamassa", "gesso"],
  "4674": ["ferragem", "ferramenta", "parafuso", "prego"],
  "4675": ["vidro", "espelho", "vidraça"],
  "4676": ["tinta", "verniz", "esmalte"],
  "4677": ["material elétrico", "lâmpada", "luminária"],
  "4679": ["material de construção", "material diverso"],

  // ── Indústria (26xx) — equipamentos eletrônicos ─────────────────────────────
  "2610": ["componente eletrônico", "circuito integrado", "placa eletrônica"],
  "2620": ["computador", "equipamento de informática", "servidor"],
  "2630": ["equipamento de comunicação", "roteador", "switch", "modem"],
  "2640": ["equipamento de áudio", "equipamento de vídeo", "TV", "câmera"],
  "2651": ["instrumento de medição", "equipamento de precisão"],
  "2660": ["equipamento médico", "aparelho hospitalar", "instrumento médico"],

  // ── Serviços de TI (62xx) ───────────────────────────────────────────────────
  "6201": ["software", "sistema", "aplicativo", "desenvolvimento de software", "programa"],
  "6202": ["consultoria de TI", "tecnologia da informação", "suporte técnico"],
  "6203": ["licença de software", "software", "assinatura digital"],
  "6204": ["consultoria em TI", "tecnologia", "sistemas"],
  "6209": ["suporte técnico", "manutenção de TI", "infraestrutura de TI"],

  // ── Telecomunicações (61xx) ─────────────────────────────────────────────────
  "6110": ["telecom", "central telefônica", "serviço de telecom"],
  "6120": ["internet", "banda larga", "fibra óptica"],
  "6130": ["telecom", "rádio", "comunicação"],
  "6140": ["telecom", "operadora", "celular"],
  "6150": ["telecom", "retransmissão", "TV"],

  // ── Construção (43xx) ───────────────────────────────────────────────────────
  "4311": ["obra", "construção", "reforma", "infraestrutura"],
  "4312": ["pavimentação", "asfalto", "calcamento"],
  "4313": ["pintura", "acabamento", "revestimento"],
  "4321": ["instalação elétrica", "elétrica", "fiação"],
  "4322": ["instalação hidráulica", "encanamento", "esgoto"],
  "4329": ["instalação", "manutenção predial", "ar condicionado"],
  "4331": ["reforma", "reparo", "acabamento"],
  "4332": ["pintura", "acabamento", "revestimento"],
  "4333": ["acabamento", "revestimento", "piso", "azulejo"],
  "4334": ["impermeabilização", "cobertura", "telhado"],

  // ── Limpeza (81xx) ──────────────────────────────────────────────────────────
  "8111": ["limpeza", "higienização", "copeiragem", "conservação predial"],
  "8112": ["limpeza", "desinfecção", "produtos de limpeza"],
  "8113": ["coleta de lixo", "resíduos sólidos", "saneamento"],
  "8121": ["limpeza", "impermeabilização"],
  "8122": ["limpeza", "desentupimento", "dedetização"],
  "8129": ["limpeza", "conservação"],

  // ── Segurança (80xx) ────────────────────────────────────────────────────────
  "8011": ["vigilância", "segurança patrimonial", "monitoramento"],
  "8012": ["segurança", "porteiro", "controle de acesso"],
  "8013": ["câmera", "CFTV", "monitoramento", "alarme"],
  "8020": ["segurança", "investigação", "vigilância"],

  // ── Transporte (49xx) ───────────────────────────────────────────────────────
  "4911": ["transporte", "ônibus", "frota"],
  "4912": ["transporte", "veículo", "fretamento"],
  "4921": ["transporte de carga", "caminhão", "fretamento"],
  "4922": ["transporte de carga", "caminhão"],
  "4923": ["transporte", "carga", "frota"],
  "4924": ["transporte", "carga refrigerada"],
  "4925": ["transporte", "mudança"],
  "4929": ["transporte", "frota"],
  "4930": ["transporte", "táxi", "frota"],

  // ── Alimentação (56xx) ──────────────────────────────────────────────────────
  "5611": ["restaurante", "refeição", "alimentação", "merenda"],
  "5612": ["refeição", "alimentação", "merenda escolar", "cesta básica"],
  "5620": ["catering", "evento", "bufê", "alimentação"],

  // ── Saúde (86xx) ────────────────────────────────────────────────────────────
  "8610": ["saúde", "atendimento médico", "consultório"],
  "8621": ["saúde", "consultório odontológico"],
  "8622": ["saúde", "laboratório", "exame"],
  "8630": ["saúde", "atendimento médico"],
  "8640": ["saúde", "fisioterapia"],
  "8650": ["saúde", "enfermagem", "home care"],
  "8660": ["saúde", "atendimento"],
  "8690": ["saúde", "atendimento"],

  // ── Educação (85xx) ─────────────────────────────────────────────────────────
  "8511": ["educação", "ensino", "creche"],
  "8512": ["educação", "ensino fundamental"],
  "8513": ["educação", "ensino médio"],
  "8520": ["educação", "ensino técnicoico"],
  "8531": ["educação", "ensino superior"],
  "8532": ["educação", "pós-graduação"],
  "8541": ["educação", "curso livre"],
  "8542": ["educação", "curso de idioma"],
  "8550": ["educação", "treinamento"],

  // ── Agricultura (01xx) ──────────────────────────────────────────────────────
  "0111": ["semente", "muda", "agricultura"],
  "0112": ["grão", "cereais", "agricultura"],
  "0113": ["fruta", "hortifruti", "agricultura"],
  "0114": ["hortaliça", "hortifruti"],
  "0115": ["agricultura", "insumo agrícola"],
  "0116": ["semente", "muda", "viveiro"],
  "0119": ["agricultura", "insumo"],
  "0121": ["gado", "bovino", "pecuária"],
  "0122": ["gado", "leite", "pecuária"],
  "0123": ["suíno", "pecuária"],
  "0124": ["aves", "frango", "avicultura"],
  "0125": ["animal", "ovino", "caprino"],
  "0126": ["insumo", "semente", "agricultura"],
  "0127": ["caça", "criação de animal"],
  "0128": ["inseto", "criação"],

  // ── Energia (35xx) ──────────────────────────────────────────────────────────
  "3511": ["energia elétrica", "geração", "distribuição"],
  "3512": ["energia elétrica", "transmissão"],
  "3513": ["energia elétrica", "distribuição"],
  "3514": ["energia", "comércio de energia"],
  "3520": ["gás", "distribuição de gás"],
  "3530": ["vapor", "água quente", "energia térmica"],

  // ── Vestuário (14xx) ────────────────────────────────────────────────────────
  "1411": ["roupa", "vestuário", "uniforme"],
  "1412": ["roupa", "vestuário", "peça íntima"],
  "1413": ["roupa", "vestuário", "camiseta"],
  "1414": ["roupa", "vestuário", "acessório"],
  "1419": ["roupa", "vestuário"],
  "1421": ["uniforme", "roupa profissional", "EPI"],
  "1422": ["uniforme", "roupa"],
  "1423": ["roupa", "vestuário"],
  "1431": ["chapéu", "boné", "acessório"],
  "1432": ["bolsa", "mala", "acessório"],
  "1433": ["calçado", "sapato"],
  "1439": ["acessório", "vestuário"],

  // ── Mobiliário (31xx) ───────────────────────────────────────────────────────
  "3101": ["mobiliário", "móvel", "madeira"],
  "3102": ["mobiliário", "móvel", "estofado"],
  "3103": ["mobiliário", "móvel"],
  "3121": ["móvel", "madeira"],
  "3122": ["móvel", "metal"],
  "3299": ["móvel", "diversos"],
};

// ── Fallback por DIVISÃO CNAE (2 dígitos) ──────────────────────────────────────
const CNAE_DIV_KEYWORDS: Record<string, string[]> = {
  "01": ["agricultura", "insumo agrícola", "semente", "animal", "pecuária"],
  "02": ["silvicultura", "madeira", "floresta"],
  "03": ["pesca", "pescado", "aquicultura"],
  "10": ["alimento", "genero alimenticio"],
  "11": ["bebida", "água", "suco", "refrigerante"],
  "12": ["cigarro", "tabaco"],
  "13": ["têxtil", "fio", "tecido"],
  "14": ["roupa", "vestuário", "uniforme"],
  "15": ["couro", "calçado", "bolsa"],
  "16": ["madeira", "móvel", "compensado"],
  "17": ["papel", "celulose", "papelão"],
  "18": ["impressão", "impresso", "material gráfico"],
  "19": ["couro", "pele"],
  "20": ["químico", "produto químico", "resina"],
  "21": ["químico", "fármaco", "cosmético"],
  "22": ["borracha", "plástico", "artefato de plástico"],
  "23": ["cimento", "cerâmica", "vidro", "material de construção"],
  "24": ["metalurgia", "aço", "metal"],
  "25": ["metal", "ferragem", "estrutura metálica"],
  "26": ["eletrônico", "equipamento de informática", "componente eletrônico"],
  "27": ["material elétrico", "fio", "cabo"],
  "28": ["máquina", "equipamento industrial"],
  "29": ["veículo", "automóvel", "caminhão"],
  "30": ["veículo", "ônibus", "caminhão"],
  "31": ["mobiliário", "móvel", "cadeira", "mesa"],
  "32": ["eletrodoméstico", "móvel", "instrumento musical"],
  "33": ["manutenção", "reparo", "assistência técnica"],
  "35": ["energia", "gás", "eletricidade"],
  "36": ["água", "coleta", "resíduo"],
  "37": ["coleta de lixo", "resíduo", "reciclagem"],
  "38": ["resíduo", "reciclagem", "tratamento de lixo"],
  "39": ["reciclagem", "resíduo"],
  "41": ["construção", "obra", "edificação"],
  "42": ["infraestrutura", "obra", "pavimentação"],
  "43": ["construção", "reforma", "acabamento", "pintura"],
  "45": ["veículo", "automóvel", "manutenção de veículo"],
  "46": ["genero alimenticio", "material de limpeza", "material de escritorio", "material de construcao", "ferramenta manual", "papelaria"],
  "47": ["genero alimenticio", "material de limpeza", "material de escritorio", "material escolar", "ferramenta manual", "papelaria"],
  "49": ["transporte", "frota", "fretamento"],
  "50": ["veículo", "navegação"],
  "51": ["transporte aéreo", "carga aérea"],
  "52": ["armazenagem", "logística", "depósito"],
  "53": ["correio", "entrega", "logística"],
  "55": ["hospedagem", "hotel", "alojamento"],
  "56": ["alimentação", "refeição", "restaurante"],
  "58": ["livro", "software", "publicação", "conteúdo digital"],
  "59": ["filme", "vídeo", "produção audiovisual"],
  "60": ["rádio", "TV", "comunicação"],
  "61": ["telecom", "telecomunicação", "internet"],
  "62": ["software", "TI", "tecnologia da informação"],
  "63": ["consultoria em ti", "plataforma digital", "servico de ti"],
  "64": ["seguro", "financeiro"],
  "65": ["financeiro", "banco"],
  "66": ["seguro", "previdência"],
  "68": ["imóvel", "imobiliária", "locação"],
  "69": ["contabilidade", "consultoria", "serviço profissional"],
  "70": ["consultoria", "escritório", "serviço profissional"],
  "71": ["engenharia", "arquitetura", "consultoria técnica"],
  "72": ["pesquisa", "ciência", "laboratório"],
  "73": ["publicidade", "marketing", "propaganda"],
  "74": ["design", "tradução", "serviço profissional"],
  "75": ["veterinário", "animal"],
  "77": ["locação", "aluguel", "leasing"],
  "78": ["recrutamento", "RH", "trabalho temporário"],
  "79": ["viagem", "turismo", "agência"],
  "80": ["segurança", "vigilância", "monitoramento"],
  "81": ["limpeza", "conservação", "higienização"],
  "82": ["servico de apoio administrativo", "servico de escritorio"],
  "84": [],
  "85": ["educação", "ensino", "curso"],
  "86": ["saúde", "atendimento médico", "hospital"],
  "87": ["saúde", "cuidados", "asilo"],
  "88": ["saúde", "assistência social"],
  "90": ["arte", "cultura", "espetáculo"],
  "91": ["biblioteca", "arquivo", "museu"],
  "92": ["jogo", "sorteio", "loteria"],
  "93": ["esporte", "lazer", "recreação"],
  "94": [],
  "95": ["manutenção", "reparo", "assistência técnica"],
  "96": ["cabelereiro", "estética", "serviço pessoal"],
};

/**
 * Retorna keywords de produtos/serviços para um CNAE.
 *
 * @param cnae Código CNAE (4, 5, 6 ou 7 dígitos)
 * @returns Array de keywords (produtos/serviços típicos do CNAE)
 */
export function getCnaeKeywords(cnae: string | null | undefined): string[] {
  if (!cnae) return [];
  const digits = cnae.replace(/\D/g, "");

  // 1) Tenta classe (4 dígitos) — mais específico
  const cls = digits.substring(0, 4);
  if (CNAE_CLASS_KEYWORDS[cls]) return CNAE_CLASS_KEYWORDS[cls];

  // 2) Fallback: divisão (2 dígitos) — genérico do setor
  const div = digits.substring(0, 2);
  return CNAE_DIV_KEYWORDS[div] ?? [];
}

/**
 * Retorna keywords combinadas: CNAE + keywords extraídas dos objetos.
 * O CNAE tem prioridade — é o que define o negócio da empresa.
 * As keywords dos objetos complementam com termos específicos do histórico.
 *
 * @param cnae Código CNAE do fornecedor
 * @param objetoKeywords Keywords extraídas dos objetos dos contratos
 * @returns Keywords combinadas (CNAE primeiro, depois objetos, máx 15)
 */
export function combineKeywords(
  cnae: string | null | undefined,
  objetoKeywords: string[],
): string[] {
  const norm = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

  const cnaeKws = getCnaeKeywords(cnae);
  const used = new Set<string>();
  const combined: string[] = [];

  // CNAE tem prioridade, mas reserva espaço para keywords de objetos —
  // termos extraídos do histórico de contratos são produtos reais que a
  // empresa já vendeu, mais precisos que o genérico do setor.
  const CNAE_SLOTS = 10;
  for (const k of cnaeKws) {
    if (combined.length >= CNAE_SLOTS) break;
    const n = norm(k);
    if (n.length < 4 || used.has(n)) continue;
    used.add(n);
    combined.push(k);
  }

  // Keywords dos objetos: rejeita stopwords/boilerplate e duplicatas
  // normalizadas (acento/caixa não devem gerar keyword dupla).
  for (const kw of objetoKeywords) {
    const n = norm(kw);
    if (n.length < 4 || used.has(n) || isKeywordJunk(n)) continue;
    used.add(n);
    combined.push(kw);
    if (combined.length >= 15) break;
  }

  return combined.slice(0, 15);
}

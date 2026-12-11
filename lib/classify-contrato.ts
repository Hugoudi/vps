/**
 * classify-contrato.ts
 *
 * Funções de classificação automática para PncpContratoCache.
 * Derivam segmento, categoriaObjeto e faixaValor a partir dos dados
 * já disponíveis no registro — sem chamadas externas.
 *
 * segmento        → O QUE FOI CONTRATADO (objeto > cnaeDescricao > cnae)
 * categoriaObjeto → Categoria específica pelo texto do objeto
 * faixaValor      → Faixa pelo valorGlobal
 */

// ── Segmentos canônicos ────────────────────────────────────────────────────────
export const SEGMENTOS = [
  "SAUDE",
  "EDUCACAO",
  "CONSTRUCAO",
  "TI",
  "ALIMENTACAO",
  "COMBUSTIVEL",
  "TRANSPORTE",
  "LIMPEZA",
  "SEGURANCA",
  "ENERGIA",
  "EQUIPAMENTOS",
  "MANUTENCAO",
  "AGRO",
  "CULTURA",
  "SERVICOS",
  "COMERCIO",
  "INDUSTRIA",
  "OUTROS",
] as const;

export type Segmento = (typeof SEGMENTOS)[number];

// ── Faixas de valor ────────────────────────────────────────────────────────────
export const FAIXAS = ["MICRO", "PEQUENO", "MEDIO", "GRANDE", "MEGA"] as const;
export type FaixaValor = (typeof FAIXAS)[number];

// ── Helpers internos ──────────────────────────────────────────────────────────

/** Remove acentos e coloca em minúsculas para matching */
function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

// ── Classificação por texto do objeto ─────────────────────────────────────────
const OBJETO_RULES: Array<[RegExp, Segmento]> = [
  // Saúde — prioridade máxima pois é muito específico
  [/medicamento|remedio|farmaci|vacin|insumo farm|suplemento alimentar|correlato|material medico|cirurg|hospitalar|ortoped|odontol|protetico|hemodinamico/, "SAUDE"],
  // Construção
  [/paviment|asfalt|calcament|calcada|obra|construcao|reforma|infraestrutura|engenharia|muro|ponte|viaduto|dreno|esgoto|rede agua|rede esgoto|demolisc|impermeab|cobertura|telhado|alvenaria|concreto/, "CONSTRUCAO"],
  // TI
  [/software|sistema de|tecnologia da informacao|informatica|computador|notebook|servidor|switch|roteador|rede de dados|telecom|suporte tecnico|licenca|assinatura digital|cloud|nuvem|ti |t\.i\.|app |aplicativo/, "TI"],
  // Alimentação
  [/genero alimenticio|alimento|refeicao|merenda|hortifruti|hortigranjeiro|pao |arroz|feijao|fuba|carne|leite|oleo comestivel|alimentacao escolar|kit alimentacao|cestas basic/, "ALIMENTACAO"],
  // Combustível (antes de transporte)
  [/combustivel|gasolina|diesel|etanol|oleo lubrificante|oleo diesel|alcool/, "COMBUSTIVEL"],
  // Transporte/Veículos
  [/veiculo|automovel|ambulancia|onibus|caminhao|motocicleta|frota|manutencao de veiculo|pneu|locacao de veiculo|transporte escolar|fretamento/, "TRANSPORTE"],
  // Educação
  [/material escolar|didatico|ensino|educacional|livro didatico|apostila|pedagogic|kit escolar|uniforme escolar|mobiliario escolar|quadro branco|lousa/, "EDUCACAO"],
  // Limpeza
  [/limpeza|higiene|desinfe|saneamento|produto de limpeza|material de limpeza|coleta de lixo|residuos solidos|higienizacao/, "LIMPEZA"],
  // Segurança
  [/vigilancia|seguranca patrimonial|monitoramento|cftv|camera de seguranca|alarme|cerca eletrica|portaria/, "SEGURANCA"],
  // Energia
  [/energia eletrica|iluminac|luminaria|poste|gerador|sistema fotovoltaico|solar|subestacao/, "ENERGIA"],
  // Equipamentos/Mobiliário
  [/mobiliario|movel |cadeira|mesa |armario|equipamento|eletrodomestico|eletroeletronico|ar condicionado|aparelho/, "EQUIPAMENTOS"],
  // Manutenção
  [/manutencao|conservacao|reparo|assistencia tecnica|revisao|manutencao predial|manutencao corretiva|manutencao preventiva/, "MANUTENCAO"],
  // Agro
  [/semente|adubo|fertilizante|agronomia|agricola|insumo agricola|veterinario|animal|bovino|suino|aves|muda |poda/, "AGRO"],
  // Cultura/Esporte
  [/cultural|esportivo|recreativo|musica|teatro|evento|show|festa|come\-morativo|festival/, "CULTURA"],
];

/** Classifica pelo texto do objeto do contrato */
export function classifyCategoriaPorObjeto(objeto: string | null | undefined): Segmento | null {
  if (!objeto) return null;
  const o = norm(objeto);
  for (const [re, seg] of OBJETO_RULES) {
    if (re.test(o)) return seg;
  }
  return null;
}

// ── Classificação por CNAE ─────────────────────────────────────────────────────
/** Mapeia divisão CNAE (2 primeiros dígitos do código de 7 chars) → segmento */
const CNAE_DIV_MAP: Record<string, Segmento> = {
  "01": "AGRO", "02": "AGRO", "03": "AGRO",
  "10": "ALIMENTACAO", "11": "ALIMENTACAO", "12": "ALIMENTACAO",
  "13": "INDUSTRIA", "14": "INDUSTRIA", "15": "INDUSTRIA",
  "16": "INDUSTRIA", "17": "INDUSTRIA", "18": "INDUSTRIA",
  "19": "INDUSTRIA", "20": "INDUSTRIA", "21": "INDUSTRIA",
  "22": "INDUSTRIA", "23": "INDUSTRIA", "24": "INDUSTRIA",
  "25": "INDUSTRIA", "26": "TI",        "27": "INDUSTRIA",
  "28": "INDUSTRIA", "29": "TRANSPORTE","30": "TRANSPORTE",
  "31": "INDUSTRIA", "32": "INDUSTRIA", "33": "MANUTENCAO",
  "35": "ENERGIA",
  "36": "OUTROS",    "37": "OUTROS",    "38": "OUTROS",    "39": "OUTROS",
  "41": "CONSTRUCAO","42": "CONSTRUCAO","43": "CONSTRUCAO",
  "45": "TRANSPORTE","46": "COMERCIO",  "47": "COMERCIO",
  "49": "TRANSPORTE","50": "TRANSPORTE","51": "TRANSPORTE",
  "52": "TRANSPORTE","53": "TRANSPORTE",
  "55": "OUTROS",    "56": "ALIMENTACAO",
  "58": "TI",        "59": "CULTURA",   "60": "CULTURA",
  "61": "TI",        "62": "TI",        "63": "TI",
  "64": "OUTROS",    "65": "OUTROS",    "66": "OUTROS",
  "68": "OUTROS",
  "69": "SERVICOS",  "70": "SERVICOS",  "71": "SERVICOS",
  "72": "SERVICOS",  "73": "SERVICOS",  "74": "SERVICOS",  "75": "AGRO",
  "77": "SERVICOS",  "78": "SERVICOS",  "79": "SERVICOS",
  "80": "SEGURANCA", "81": "LIMPEZA",   "82": "SERVICOS",
  "84": "OUTROS",
  "85": "EDUCACAO",
  "86": "SAUDE",     "87": "SAUDE",     "88": "SAUDE",
  "90": "CULTURA",   "91": "CULTURA",   "92": "CULTURA",   "93": "CULTURA",
  "94": "SERVICOS",  "95": "MANUTENCAO","96": "SERVICOS",
};

/** Exceções por CLASSE (4 primeiros dígitos) que refinam a divisão */
const CNAE_CLASS_OVERRIDE: Record<string, Segmento> = {
  "4644": "SAUDE",      // Medicamentos atacado
  "4771": "SAUDE",      // Farmácia varejo
  "4772": "SAUDE",      // Cosméticos/higiene
  "4631": "ALIMENTACAO","4632": "ALIMENTACAO","4633": "ALIMENTACAO",
  "4634": "ALIMENTACAO","4635": "ALIMENTACAO","4636": "ALIMENTACAO",
  "4637": "ALIMENTACAO","4639": "ALIMENTACAO",
  "4721": "ALIMENTACAO","4722": "ALIMENTACAO","4724": "ALIMENTACAO",
  "4731": "COMBUSTIVEL","4732": "COMBUSTIVEL",
  "4511": "TRANSPORTE", "4512": "TRANSPORTE",
  "4530": "TRANSPORTE", "4541": "TRANSPORTE",
  "2660": "SAUDE",      // equipamentos médicos
};

export function classifySegmentoByCnae(cnae: string | null | undefined): Segmento | null {
  if (!cnae) return null;
  const digits = cnae.replace(/\D/g, "");
  // Tenta classe (4 dígitos) primeiro
  const cls = digits.substring(0, 4);
  if (CNAE_CLASS_OVERRIDE[cls]) return CNAE_CLASS_OVERRIDE[cls];
  // Divisão (2 dígitos)
  const div = digits.substring(0, 2);
  return CNAE_DIV_MAP[div] ?? null;
}

// ── Segmento final (objeto > cnaeDescricao > cnae) ────────────────────────────
/**
 * Determina o segmento final do contrato.
 * Prioridade: texto do objeto (o que foi contratado) > CNAE do fornecedor.
 */
export function classifySegmento(
  objeto: string | null | undefined,
  cnae: string | null | undefined,
  cnaeDescricao: string | null | undefined,
): Segmento {
  // 1) Texto do objeto (mais específico para o contrato)
  const byObjeto = classifyCategoriaPorObjeto(objeto);
  if (byObjeto) return byObjeto;

  // 2) Descrição do CNAE como texto (fallback intermediário)
  if (cnaeDescricao) {
    const byDesc = classifyCategoriaPorObjeto(cnaeDescricao);
    if (byDesc) return byDesc;
  }

  // 3) Código CNAE
  const byCnae = classifySegmentoByCnae(cnae);
  if (byCnae) return byCnae;

  return "OUTROS";
}

// ── Faixa de valor ────────────────────────────────────────────────────────────
/**
 * Classifica o valor global do contrato em faixas.
 *  MICRO    < R$ 5.000
 *  PEQUENO  R$ 5.000 – R$ 50.000
 *  MEDIO    R$ 50.000 – R$ 500.000
 *  GRANDE   R$ 500.000 – R$ 5.000.000
 *  MEGA     > R$ 5.000.000
 */
export function classifyFaixaValor(valor: number | null | undefined): FaixaValor | null {
  if (valor === null || valor === undefined || isNaN(valor)) return null;
  if (valor < 5_000)       return "MICRO";
  if (valor < 50_000)      return "PEQUENO";
  if (valor < 500_000)     return "MEDIO";
  if (valor < 5_000_000)   return "GRANDE";
  return "MEGA";
}

// ── Classificação completa (conveniência) ─────────────────────────────────────
export interface ContratoCamposClassificacao {
  segmento:        Segmento;
  categoriaObjeto: Segmento | null;
  faixaValor:      FaixaValor | null;
}

export function classifyContrato(params: {
  objeto:        string | null | undefined;
  valorGlobal:   number | null | undefined;
  cnae:          string | null | undefined;
  cnaeDescricao: string | null | undefined;
}): ContratoCamposClassificacao {
  return {
    segmento:        classifySegmento(params.objeto, params.cnae, params.cnaeDescricao),
    categoriaObjeto: classifyCategoriaPorObjeto(params.objeto),
    faixaValor:      classifyFaixaValor(params.valorGlobal),
  };
}

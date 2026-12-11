/**
 * Filtro de qualidade para keywords de radar/digest PNCP.
 *
 * Bug real (06/10): keywords auto-extraídas do objeto do contrato geraram
 * termos genéricos ("aquisição", "conforme", "material de consumo") que
 * matcharam milhares de editais irrelevantes — o feed da usuária virou
 * ~97% ruído. Toda criação/sugestão de keyword passa por aqui.
 *
 * Dois níveis de termo ruim:
 *  ACTION — o ato de comprar ("aquisição", "contratação", "fornecimento")
 *           à esquerda da frase = keyword lixo; dentro do meio é conector.
 *  GENERIC — substantivos vagos ("material", "consumo", "equipamento")
 *           sozinhos = ruído; compondo frase específica são válidos
 *           ("material elétrico" é keyword boa).
 */

const CONNECTORS = new Set([
  "de", "do", "da", "das", "dos", "para", "pra", "com", "sem", "em", "e",
  "a", "o", "os", "as", "no", "na", "nos", "nas", "por", "sob", "sobre",
  "entre", "ate", "ao", "aos", "pelo", "pela", "pelos", "pelas",
  "um", "uma", "uns", "umas", "seu", "sua", "seus", "suas",
]);

// Ato de contratar / boilerplate processual — liderando a frase = ruído
const ACTION_WORDS = new Set([
  "aquisicao", "contratacao", "fornecimento", "prestacao", "compra", "compras",
  "locacao", "licitacao", "pregao", "edital", "homologacao", "adjudicacao",
  "dispensa", "inexigibilidade", "chamamento", "concorrencia", "certame",
  "processo", "procedimento", "julgamento", "sessao", "registro",
  "contratar", "fornecer", "atender", "suprir", "executar", "realizar",
  "promover", "suprimento", "execucao", "realizacao", "contratacao",
]);

// Substantivos vagos / boilerplate de objeto — não descrevem produto sozinhos
const GENERIC_WORDS = new Set([
  "material", "materiais", "produto", "produtos", "servico", "servicos",
  "equipamento", "equipamentos", "item", "itens", "insumo", "insumos",
  "empresa", "empresas", "pessoa", "juridica", "fisica", "fornecedor",
  "fornecedora", "licitante", "orgao", "orgaos", "prefeitura", "municipio",
  "municipal", "secretaria", "estado", "estadual", "governo", "federal",
  "administracao", "publica", "publico", "entidade", "setor", "departamento",
  "conforme", "futura", "futuro", "eventual", "eventuais", "complementar",
  "complementares", "subsequente", "demanda", "necessidade", "necessidades",
  "atendimento", "prazo", "vigencia", "meses", "dias", "anos", "quantidade",
  "valor", "valores", "unitario", "total", "global", "estimado", "referencia",
  "objeto", "objetivo", "escopo", "finalidade", "uso", "consumo",
  "continuado", "continuada", "parcelada", "destinado", "destinada",
  "destinados", "visando", "objetivando", "garantir", "assegurar",
  "disponibilizar", "contribuir", "possibilitar",
  "diversos", "diversas", "diverso", "diversa", "geral", "gerais", "varios",
  "varias", "variados", "variadas", "outros", "outras", "correlatos",
  "correlatas", "afins", "conexos", "conexas", "especificos", "especificas",
  "comum", "comuns", "tipo", "tipos", "especie", "especies", "especializado",
  "especializada", "preco", "precos", "pedido", "pedidos", "cobrir", "mod",
  "ata", "empenha", "despesa", "numero", "credenciamento", "resultado",
  "partir", "gerado", "presente", "consumo", "filtro",
]);

const ANY_BAD = new Set([...ACTION_WORDS, ...GENERIC_WORDS]);

export function normalizeKeywordText(s: string): string {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function contentTokens(norm: string): string[] {
  return norm.split(" ").filter((t) => t.length > 0 && !CONNECTORS.has(t));
}

/**
 * true = keyword é ruído:
 *  - toda feita de termos genéricos ("material de consumo", "aquisição")
 *  - começa com verbo/processo de contratação ("aquisição de materiais")
 *  - token único stopword ou curto demais
 */
export function isJunkKeyword(raw: string): boolean {
  const norm = normalizeKeywordText(raw);
  if (!norm) return true;
  const tokens = contentTokens(norm);
  if (tokens.length === 0) return true;
  if (tokens.every((t) => ANY_BAD.has(t) || /^\d+$/.test(t))) return true;
  if (ACTION_WORDS.has(tokens[0])) return true;
  if (tokens.length === 1 && (tokens[0].length < 3 || ANY_BAD.has(tokens[0]))) return true;
  return false;
}

/**
 * Limpa uma keyword candidata para uso em sugestões automáticas:
 *  - borda esquerda: remove ACTION + conectores
 *    ("aquisição de materiais elétricos" → "materiais eletricos")
 *  - borda direita: remove qualquer termo vazio + conectores
 *    ("refletores para uso" → "refletores")
 * Retorna a frase limpa ou null se só sobra lixo/conector.
 */
export function cleanKeyword(raw: string): string | null {
  const norm = normalizeKeywordText(raw);
  if (!norm) return null;
  const all = norm.split(" ");
  let i = 0, j = all.length - 1;
  while (i <= j && (CONNECTORS.has(all[i]) || ACTION_WORDS.has(all[i]))) i++;
  while (j >= i && (CONNECTORS.has(all[j]) || ANY_BAD.has(all[j]) || /^\d+$/.test(all[j]))) j--;
  if (i > j) return null;
  const cleaned = all.slice(i, j + 1).join(" ");
  if (cleaned.length < 3) return null;
  if (isJunkKeyword(cleaned)) return null;
  return cleaned;
}

/**
 * keyword-stopwords.ts
 *
 * Lista única de termos que NUNCA devem virar keyword de monitoramento PNCP.
 * Normalizada: minúsculas, sem acentos (comparar após normalizeKeywordTerm()).
 *
 * Cobre 3 classes de ruído:
 *  - boilerplate processual PNCP (empenho, homologação, proposta de preços...)
 *  - termos administrativos/genéricos (órgão, valor, período, empresa...)
 *  - stopwords básicas de português e verbos auxiliares
 *  - descritores de atividade econômica (varejo, atacado, distribuição...)
 *
 * NUNCA incluir substantivos de produto aqui (água, bomba, válvula, cimento...)
 * — eles são itens legítimos de licitação.
 */

export const KEYWORD_STOPWORDS = new Set<string>([
  // ── Stopwords básicas + verbos auxiliares ──────────────────────────
  "a", "o", "os", "as", "e", "ou", "de", "do", "da", "dos", "das",
  "em", "no", "na", "nos", "nas", "por", "para", "com", "sem", "sob",
  "sobre", "entre", "ate", "apos", "antes", "desde", "durante",
  "que", "qual", "quais", "quando", "onde", "como", "mais", "menos",
  "muito", "pouco", "cada", "todo", "toda", "todos", "todas",
  "outro", "outra", "outros", "outras", "mesmo", "mesma", "vez", "vezes",
  "coisa", "coisas", "algo", "nada", "tudo", "seu", "sua", "seus", "suas",
  "meu", "minha", "nosso", "nossa", "este", "esta", "esse", "essa",
  "isto", "aquilo", "aqui", "ali", "la", "ai", "ja", "ainda", "tambem",
  "foi", "ser", "sao", "era", "foram", "sera", "serao", "seja", "sejam",
  "ter", "tem", "tinha", "haver", "ha", "haviam", "fazer", "faz",
  "feito", "podem", "pode", "podera", "deve", "devem", "devera",
  "sendo", "estao", "estava", "estavam", "fosse", "fossem", "lhe",
  "lhes", "me", "te", "cujo", "cuja", "cujos", "cujas", "qualquer",
  "quaisquer", "demais", "varios", "varias", "respectivo", "respectiva",
  "respectivos", "respectivas", "determinado", "determinada",
  "adequado", "adequada", "especifico", "especifica", "especificos",
  "especificas", "vigente", "vigentes", "atual", "atuais", "corrente",
  "correntes", "anterior", "anteriores", "posterior", "posteriores",
  "seguinte", "seguintes", "restante", "restantes", "disponivel",
  "disponiveis", "existente", "existentes", "existir", "existem",
  "constar", "constam", "constituir", "constituem", "integrar",
  "integram", "compreender", "compreendem", "abranger", "abrangem",
  "contemplar", "contemplam", "incluir", "incluem", "excluir",
  "excluem", "conter", "contem", "possuir", "possuem", "apresentar",
  "apresentam", "atender", "atendem", "satisfazer", "satisfazem",

  // ── Boilerplate processual PNCP ────────────────────────────────────
  "aquisicao", "aquisicoes", "compra", "compras", "contratacao",
  "contratacoes", "fornecimento", "fornecimentos", "prestacao",
  "prestacoes", "objeto", "objetos", "licitacao", "licitacoes",
  "pregao", "pregoes", "dispensa", "inexigibilidade", "empenho",
  "empenhos", "minuta", "minutas", "custear", "proveniente",
  "despesa", "despesas", "horas", "aditamento", "adatamento",
  "ata", "atas", "registro", "registros", "homologacao", "homologada",
  "homologadas", "adjudicacao", "adjudicado", "adjudicatario",
  "julgamento", "julgada", "classificacao", "avaliacao", "pontuacao",
  "criterio", "criterios", "melhor", "maior", "menor", "maiores",
  "menores", "proposta", "propostas", "lance", "lances", "habilitacao",
  "habilitacoes", "desclassificacao", "desclassificado", "sessao",
  "sessoes", "pregoeiro", "pregoeira", "comissao", "comissoes",
  "autorizacao", "autorizacoes", "aprovacao", "aprovacoes",
  "vencedor", "vencedora", "vencedores", "licitante", "licitantes",
  "proponente", "proponentes", "participante", "participantes",
  "concorrente", "concorrentes", "documento", "documentos", "certidao",
  "certidoes", "alvara", "alvaras", "licenca", "licencas", "permissao",
  "permissoes", "nota", "notas", "fiscal", "fiscais", "faturamento",
  "recebimento", "recebimentos", "pagamento", "pagamentos", "entrega",
  "entregas", "processo", "processos", "modelo", "modelos", "tipo",
  "tipos", "forma", "formas", "meio", "meios", "caso", "casos",
  "situacao", "situacoes", "observacao", "observacoes", "informacao",
  "informacoes", "detalhe", "detalhes", "descricao", "descricoes",
  "caracteristica", "caracteristicas", "especificacao", "especificacoes",
  "item", "itens", "lote", "lotes", "quantidade", "quantidades",
  "unidade", "unidades", "medida", "medidas", "numero", "numeros",
  "serie", "series", "codigo", "codigos", "referencia", "referencias",
  "marca", "marcas", "clausula", "clausulas", "condicao", "condicoes",
  "requisito", "requisitos", "necessidade", "necessidades", "demanda",
  "demandas", "suprimento", "suprimentos", "atendimento", "formacao",
  "formalizacao", "termo", "termos", "aditivo", "aditivos", "portaria",
  "portarias", "decreto", "decretos", "lei", "leis", "resolucao",
  "resolucoes", "deliberacao", "despacho", "despachos", "artigo",
  "artigos", "paragrafo", "inciso", "alinea",

  // ── Termos administrativos/genéricos ───────────────────────────────
  "orgao", "orgaos", "entidade", "entidades", "setor", "setores",
  "departamento", "departamentos", "secretaria", "secretarias",
  "ministerio", "ministerios", "prefeitura", "prefeituras", "governo",
  "governos", "estado", "estados", "municipio", "municipios", "distrito",
  "distritos", "regiao", "regioes", "localidade", "localidades",
  "territorio", "territorios", "administracao", "administrativa",
  "administrativo", "publica", "publico", "federal", "estadual",
  "municipal", "nacional", "geral", "especial", "executivo",
  "legislativo", "valor", "valores", "custo", "custos", "preco",
  "precos", "total", "totais", "bruto", "bruta", "liquido", "liquida",
  "desconto", "descontos", "acrescimo", "acrescimos", "imposto",
  "impostos", "tributo", "tributos", "taxa", "taxas", "multa", "multas",
  "juros", "correcao", "monetaria", "monetario", "indice", "indices",
  "reajuste", "reajustes", "vigencia", "vigencias", "prazo", "prazos",
  "periodo", "periodos", "data", "datas", "inicio", "termino",
  "terminos", "mensal", "mensais", "anual", "anuais", "trimestral",
  "semestral", "futuro", "futura", "eventual", "eventuais", "local", "locais", "horario", "horarios", "hora", "horas",
  "dia", "dias", "semana", "semanas", "mes", "meses", "ano", "anos",
  "empresa", "empresas", "fornecedor", "fornecedores", "contratado",
  "contratada", "contratados", "contratante", "contratantes",
  "destinado", "destinada", "destinados", "visante", "visando",
  "objetivando", "referente", "relativo", "relativa", "relativos",
  "relativas", "conforme", "mediante", "sendo", "outros", "outras",
  "utilizado", "utilizada", "utilizados", "utilizadas", "empregado",
  "empregada", "empregados", "empregadas", "aplicado", "aplicada",
  "aplicados", "aplicadas", "exclusivo", "exclusiva", "proxima",
  "proximo", "disponivel", "disponiveis", "constante", "constantes",

  // ── Descritores de atividade econômica (não são produto) ──────────
  "varejo", "varejista", "varejistas", "atacado", "atacadista",
  "atacadistas", "comercio varejista", "comercio atacadista",
  "distribuicao", "distribuidor", "distribuidora", "distribuidores",
  "congeneres", "comercio", "comercios", "atividade", "atividades",
  "operacional", "operacao", "operacoes", "excecao", "excecoes",
  "microempreendedor", "individual", "pessoa", "pessoas", "fisica",
  "juridica", "sociedade", "empresarial", "comercial", "comerciais",
  "profissional", "profissionais", "tecnico", "tecnica", "tecnicos",
  "tecnicas", "especializado", "especializada", "especializados",
  "especializadas", "qualificado", "qualificada", "habilitado",
  "habilitada", "capacitado", "capacitada", "experiente",
  "experientes", "competente", "competentes", "idoneo", "idonea",
  "idoneidade", "regular", "regulares", "regularidade",

  // ── Numerais e conectores de texto ─────────────────────────────────
  "quatro", "cinco", "exceto", "porem", "contudo", "todavia",
  "outrossim", "alem", "inclusive", "exclusive",
]);

/**
 * Normaliza um termo para comparação com KEYWORD_STOPWORDS:
 * minúsculas + remove acentos.
 */
export function normalizeKeywordTerm(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();
}

/**
 * Retorna true se o termo é stopword/ruído (não deve virar keyword).
 */
export function isKeywordJunk(term: string): boolean {
  const n = normalizeKeywordTerm(term);
  if (!n) return true;
  if (n.length <= 3) return true;
  if (KEYWORD_STOPWORDS.has(n)) return true;
  // Frase: junk se TODAS as palavras de conteúdo (>=5 letras) são junk
  // (ex.: "empenho para custear" → empenho + custear).
  // Permite conectores ("de", "para") e misturas como "material de limpeza".
  const words = n.split(/\s+/).filter((w) => w.length >= 5);
  if (words.length > 0 && words.every((w) => KEYWORD_STOPWORDS.has(w))) {
    return true;
  }
  // 4+ consoantes seguidas = token corrompido/OCR ("operasfasda" → sfsd).
  // Isenta dígrafos válidos do português (str/scr/spr/shr) — senão
  // "construção" (nstr), "inscrição" (nscr), "abstrato" seriam falsos positivos.
  const semOnset = n.replace(/str|scr|spr|shr|sh/g, "");
  if (/[^aeiou\s]{4,}/.test(semOnset)) return true;
  return false;
}

import OpenAI from "openai";
import { z } from "zod";
import { prisma } from "@/lib/db";

export const BidParseSchema = z.object({
  orgao: z.string().min(1),
  numeroProcesso: z.string().optional(),
  numeroEdital: z.string().optional(),
  ano: z.number().optional(),
  title: z.string().optional(),
  description: z.string().optional(),
  dataAbertura: z.string().optional(), // ISO 8601 date string
  dataEncerramento: z.string().optional(), // ISO 8601 date string
  cnpj: z.string().optional().nullable(),
  items: z
    .array(
      z.object({
        // Aceita tanto formato antigo (description) quanto novo (descricaoTecnica) ou descricao
        description: z.string().optional().nullable(),
        descricaoTecnica: z.string().optional().nullable(),
        descricao: z.string().optional().nullable(),
        item: z.string().optional().nullable(),
        numero: z.string().optional().nullable(),
        codigoCATMAT: z.string().optional().nullable(),
        quantity: z.number().positive().optional().nullable(),
        quantidade: z.number().positive().optional().nullable(),
        unit: z.string().optional().nullable(),
        unidade: z.string().optional().nullable(),
        valorUnitarioEstimado: z.string().optional().nullable(),
        valorTotalEstimado: z.string().optional().nullable(),
      }).refine(data => data.description || data.descricaoTecnica || data.descricao || data.item, {
        message: "Item must have either description or descricaoTecnica"
      })
    )
    .min(0)
    .default([]),
  analise: z.record(z.any()).optional(),
});

export const SuggestionSchema = z.object({
  status: z.union([z.literal("MATCH"), z.literal("NO_MATCH")]),
  chosenProductId: z.string().optional(),
  confidence: z.number().min(0).max(1),
  candidates: z.array(
    z.object({
      productId: z.string(),
      reason: z.string(),
      confidence: z.number().min(0).max(1),
    })
  ),
  checklist: z.array(z.string()),
  gaps: z.array(z.string()).optional(),
});

export type ParsedBid = z.infer<typeof BidParseSchema>;
export type SuggestionResult = z.infer<typeof SuggestionSchema>;

/**
 * Extrai do texto bruto do edital somente a seção que provavelmente
 * contém a tabela de itens, reduzindo tokens desnecessários enviados à IA.
 * Se não encontrar marcadores reconhecíveis, retorna o texto original.
 */
function extractItemsSection(text: string): string {
  // Marcadores comuns de início de tabela de itens em editais brasileiros
  const startPatterns = [
    /\bANEXO\s+[IIV\d]+\s*[-–—]?\s*TERM[OA]\s+DE\s+REFER[EÊ]NCIA/i,
    /\bTERM[OA]\s+DE\s+REFER[EÊ]NCIA/i,
    /\bRELAÇ[ÃA]O\s+DE\s+ITENS/i,
    /\bDESCRIÇ[ÃA]O\s+DO[S]?\s+ITEM/i,
    /(?:^|\n)\s*(?:ITEM|LOTE)\s+(?:N[°º.]?\s*)?\d/im,
    /(?:^|\n)\s*(?:N[°º.]\s*)?(?:ITEM|CÓDIGO)\s+DESCRIÇ[ÃA]O/im,
  ];

  let startIdx = -1;
  for (const pattern of startPatterns) {
    const match = pattern.exec(text);
    if (match && match.index !== undefined) {
      // Pega 200 chars antes para contexto
      startIdx = Math.max(0, match.index - 200);
      break;
    }
  }

  if (startIdx === -1) return text; // não encontrou seção específica

  return text.slice(startIdx);
}

/**
 * Tenta reparar um JSON truncado pelo limite de tokens da IA.
 * Fecha arrays e objetos abertos, remove vírgulas pendentes e tenta parsear.
 */
function repairPartialJSON(raw: string): any {
  let s = raw.trimEnd();

  // Remove vírgula final antes de fechar
  s = s.replace(/,\s*$/, "");

  // Fecha strings abertas (linha cortada no meio de uma string)
  const quoteCount = (s.match(/(?<!\\)"/g) || []).length;
  if (quoteCount % 2 !== 0) s += '"';

  // Fecha arrays e objetos abertos
  const opens = (s.match(/\[/g) || []).length - (s.match(/\]/g) || []).length;
  const openCurlies = (s.match(/\{/g) || []).length - (s.match(/\}/g) || []).length;
  for (let i = 0; i < opens; i++) s += "]";
  for (let i = 0; i < openCurlies; i++) s += "}";

  return JSON.parse(s);
}

function similarityScore(text: string, other: string) {
  const normalized = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/gi, " ");
  const a = new Set(normalized(text).split(/\s+/).filter(Boolean));
  const b = new Set(normalized(other).split(/\s+/).filter(Boolean));
  const intersection = [...a].filter((word) => b.has(word)).length;
  const union = new Set([...a, ...b]).size || 1;
  return intersection / union;
}

export function suggestFromCatalog({
  itemDescription,
  catalog,
}: {
  itemDescription: string;
  catalog: { id: string; name: string; description?: string | null }[];
}): SuggestionResult {
  const scored = catalog
    .map((product) => ({
      productId: product.id,
      score: similarityScore(itemDescription, `${product.name} ${product.description ?? ""}`),
      label: product.name,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const best = scored[0];

  if (!best || best.score < 0.1) {
    return {
      status: "NO_MATCH",
      chosenProductId: undefined,
      confidence: 0,
      candidates: scored.map((s) => ({ productId: s.productId, reason: "Pouca similaridade", confidence: s.score })),
      checklist: ["Sem correspondência no catálogo"],
      gaps: ["Adicionar produto compatível no catálogo"],
    };
  }

  return {
    status: "MATCH",
    chosenProductId: best.productId,
    confidence: Math.min(1, best.score + 0.2),
    candidates: scored.map((s) => ({ productId: s.productId, reason: "Similaridade de texto", confidence: s.score })),
    checklist: ["Produto existe no catálogo", "Especificações alinham com o item"],
    gaps: best.score < 0.4 ? ["Detalhar requisitos no catálogo"] : undefined,
  };
}

export class LLMProvider {
  private client: OpenAI | null = null;
  private logContext?: { organizationId?: string; userId?: string };

  constructor(apiKey?: string, logContext?: { organizationId?: string; userId?: string }) {
    const key = apiKey || process.env.OPENAI_API_KEY;
    if (key) {
      const baseURL = process.env.OPENAI_BASE_URL; // ex: https://models.inference.ai.azure.com
      this.client = new OpenAI({ apiKey: key, ...(baseURL ? { baseURL } : {}) });
    }
    this.logContext = logContext;
  }

  private logUsage(action: string, model: string, usage: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } | null | undefined) {
    if (!usage || !this.logContext?.organizationId) return;
    const { organizationId, userId } = this.logContext;
    prisma.aiUsageLog.create({
      data: {
        organizationId,
        userId: userId ?? null,
        action,
        model,
        promptTokens: usage.prompt_tokens ?? 0,
        completionTokens: usage.completion_tokens ?? 0,
        totalTokens: usage.total_tokens ?? 0,
      },
    }).catch(() => {});
  }

  async parseBidFromText(
    text: string,
    customPrompt?: { systemPrompt: string; userPromptTemplate: string },
    skipItems?: boolean
  ): Promise<ParsedBid> {
    if (!this.client) {
      // Fallback deterministic parse: simple stub
      const stub = {
        orgao: "Orgão Desconhecido",
        title: "Licitação importada",
        description: text.slice(0, 200),
        items: [
          {
            description: text.split(/\n|\./)[0] || "Item 1",
            quantity: 1,
            unit: "un",
          },
        ],
      };
      return BidParseSchema.parse(stub);
    }

    const systemPrompt =
      customPrompt?.systemPrompt ??
      `Você é um advogado sênior especialista em análise técnica e jurídica de editais de licitação pública brasileira, com foco na Lei nº 14.133/2021.

OBJETIVO: Extrair TODAS as informações do edital de forma MINUCIOSA e ESTRUTURADA para minimizar riscos jurídicos e maximizar chances de vitória na licitação.

PROTOCOLO OBRIGATÓRIO DE LEITURA (ordem de prioridade):
1. Anexo II – Modelo de Proposta com valores estimados por item
2. Termo de Referência (Anexo I ou equivalente)
3. Tabela de itens com descrição técnica, unidade, quantidade e valor estimado
4. Condições de julgamento, habilitação, garantias e disputa

PROTOCOLO OBRIGATÓRIO DE ENTREGA EM 8 BLOCOS:
1. RESUMO EXECUTIVO (Panorama Rápido)
2. PONTOS CRÍTICOS (Riscos Jurídicos e de Inabilitação)
3. ESTRUTURAÇÃO DA PROPOSTA COMERCIAL
4. DOCUMENTOS E DECLARAÇÕES DE HABILITAÇÃO
5. CHECKLIST PRÁTICO DE PARTICIPAÇÃO
6. ANÁLISE JURÍDICA E ESTRATÉGICA
7. SUGESTÕES TÁTICAS PARA VENCER A LICITAÇÃO
8. TABELA DETALHADA DOS ITENS LICITADOS

REGRAS DE SEGURANÇA MÁXIMA:
- Extração direta e literal dos dados sensíveis.
- Zero hipótese, zero inferência, zero preenchimento aproximado.
- Sempre indicar omissões, contradições e riscos jurídicos quando identificados no texto.

DETALHAMENTO MÍNIMO POR BLOCO:
- BLOCO 1 (Resumo Executivo): modalidade e número da licitação, objeto e escopo, valor estimado total, critério de julgamento e modo de disputa, exclusividade/preferência para ME/EPP/MEI, portal e data da sessão pública.
- BLOCO 2 (Pontos Críticos): extrair literalmente todos os riscos; citar item/cláusula exatos que geram inabilitação, desclassificação ou sanção; destacar obrigações ocultas e conflitos/omissões entre documentos.
- BLOCO 3 (Estruturação da Proposta): orientar preenchimento no sistema eletrônico, declaração de valores/marcas/fabricantes/descrição técnica, validade mínima, encargos, travas de preço, garantias/cobertura/substituição/transporte e dispositivos legais complementares aplicáveis.
- BLOCO 4 (Habilitação): listar documentos por tipo (jurídico, fiscal, técnico, econômico), indicar anexos/modelos e informar documentos exigidos já na proposta inicial.
- BLOCO 5 (Checklist): quadro prático com etapas e documentos, incluindo coluna "Conferido", cadastro, envio da proposta, habilitação, ata, prazos e entrega.
- BLOCO 6 (Análise Jurídica): apontar cláusulas abusivas/ilegais/desproporcionais, vícios formais/restrições à competitividade e viabilidade de impugnação/esclarecimento com fundamento na Lei 14.133/2021.
- BLOCO 7 (Sugestões Táticas): empate ficto (LC 123/2006), estratégias para ME/EPP/MEI, diligência técnica/amostras/recursos e precificação diante de vedação a reajuste.
- BLOCO 8 (Tabela de Itens): para cada item, transcrever literalmente número do item, código CATMAT (se houver), descrição técnica completa, unidade, quantidade, valor unitário estimado e valor total estimado.

Retorne um JSON com a seguinte estrutura OBRIGATÓRIA:

{
  "orgao": "Nome completo do órgão",
  "cnpj": "CNPJ do órgão licitante no formato XX.XXX.XXX/XXXX-XX ou null se não encontrado",
  "numeroProcesso": "Número do processo",
  "numeroEdital": "Ex: Pregão Eletrônico nº 132/2025",
  "ano": 2025,
  "title": "Objeto resumido da licitação",
  "description": "Descrição completa e literal do objeto conforme o edital",
  "dataAbertura": "2026-01-21T10:00:00",
  "dataEncerramento": "YYYY-MM-DDTHH:mm:ss ou null",
  "items": [
    {
      "numero": "1",
      "codigoCATMAT": "BR0012345 ou null",
      "descricaoTecnica": "Descrição COMPLETA e LITERAL do item conforme edital, incluindo TODAS as especificações técnicas",
      "quantidade": 10,
      "unidade": "UN",
      "valorUnitarioEstimado": "R$ 1.209,25",
      "valorTotalEstimado": "R$ 12.092,50"
    }
  ],
  "analise": {
    "resumoExecutivo": {
      "modalidade": "Pregão Eletrônico",
      "numeroCompleto": "Pregão Eletrônico nº 132/2025",
      "objeto": "Descrição do objeto",
      "valorEstimadoTotal": "R$ 1.177.182,38",
      "criterioJulgamento": "Menor Preço por ITEM",
      "modoDisputa": "Aberto (Intervalo Mínimo: R$ 0,01)",
      "exclusividadeMEEPP": "SIM. Itens Exclusivos, Cotas Reservadas e Empate Ficto",
      "portalEletronico": "www.licitanet.com.br",
      "dataHoraSessao": "21/01/2026, às 10:00h",
      "regimeExecucao": "Sistema de Registro de Preços",
      "legislacao": "Lei nº 14.133/2021",
      "cnpj": "CNPJ do órgão licitante no formato XX.XXX.XXX/XXXX-XX ou null"
    },
    "bloco1_identificacao": {
      "tabelaCompleta": {
        "dataHoraSessao": "21/01/2026, às 10:00h (horário de Brasília)",
        "limitePropostas": "Data e hora limite",
        "prazoImpugnacoes": "Até 3 dias úteis antes da abertura",
        "prazoEsclarecimentos": "Prazo para esclarecimentos",
        "modoDisputa": "Aberto com intervalo mínimo",
        "criterioJulgamento": "Menor Preço por ITEM"
      },
      "notasEstrategicas": "Observações sobre recursos, prazos e manifestações"
    },
    "bloco2_objeto": {
      "descricaoLiteral": "Transcrição LITERAL e COMPLETA do objeto conforme consta no edital",
      "padronizacaoMarcas": "Marcas, catálogos ou padrões obrigatórios (ou N/A)",
      "exemplosItens": "Lista dos principais itens/grupos (ex: Cadeiras, computadores, ar-condicionado)",
      "obrigatoriedadesTecnicas": "Requisitos técnicos OBRIGATÓRIOS sob pena de DESCLASSIFICAÇÃO",
      "especificacoesDetalhadas": "Detalhamento técnico completo de cada categoria de item"
    },
    "bloco3_habilitacao_juridica": {
      "documentosJuridicos": [
        "Documento de identidade",
        "Ato constitutivo/contrato social",
        "Certidão da Junta Comercial (prazo de validade)",
        "Consultas de inidoneidade (CEIS, CNEP, CNJ, TCU)"
      ],
      "documentosFiscais": [
        "CNPJ e Inscrições",
        "Alvará de funcionamento",
        "Certidões federais, estaduais, municipais",
        "FGTS (CRF)",
        "CNDT"
      ],
      "observacoes": "Detalhes importantes sobre prazos e validade"
    },
    "bloco4_qualificacao_economica": {
      "certidaoFalencia": "Exigência e prazo de validade (ex: 90 dias)",
      "balancoPatrimonial": "Exercícios exigidos (ex: 2 últimos exercícios)",
      "indicesFinanceiros": "LG, SG, LC com valores mínimos exigidos",
      "patrimonioLiquido": "Patrimônio líquido mínimo exigido",
      "regrasIndicesBaixos": "Regras se índices < 1,0",
      "outrosRequisitos": "Outros requisitos econômico-financeiros"
    },
    "bloco5_qualificacao_tecnica": {
      "atestadoCapacidade": "Requisitos do atestado de capacidade técnica",
      "experienciaPrevia": "Experiência prévia exigida",
      "objetoSimilar": "Definição de objeto similar/compatível",
      "formalidades": "Reconhecimento de firma, assinatura digital, autenticações",
      "requisitosEspecificos": "Requisitos específicos por item (ex: CREA/CFT para Item 5)"
    },
    "bloco6_sancoes": {
      "multas": "Percentuais de multas (0,5% a X%)",
      "impedimentoLicitar": "Prazo de impedimento",
      "declaracaoInidoneidade": "Condições para declaração",
      "causasEspecificas": "Causas específicas de sanção",
      "procedimentos": "Procedimentos para aplicação"
    },
    "bloco7_pagamento": {
      "prazoEntrega": "Prazo em dias corridos/úteis",
      "recebimentoProvisorio": "Condições",
      "recebimentoDefinitivo": "Condições",
      "prazoPagamento": "Ex: 30 dias após aceite",
      "documentacaoNecessaria": "Documentos para pagamento",
      "retencoesTributarias": "IRRF, CSLL, PIS, COFINS, ISS",
      "reajuste": "Prazo e índice (ex: IGP-M após 12 meses)"
    },
    "bloco8_alertas": {
      "pontosRisco": [
        {
          "risco": "Descrição do risco",
          "descricaoLiteral": "Citação LITERAL da cláusula do edital",
          "pagina": "Página X, item Y"
        }
      ],
      "assinaturasDigitais": "Requisitos de certificação",
      "cotasMEEPP": {
        "percentual": "5% para empate ficto",
        "itensExclusivos": "Lista de itens exclusivos ME/EPP",
        "cotasReservadas": "Itens com cota reservada",
        "prioridadeLocal": "Local > Regional > Estadual"
      },
      "amostras": "Exigências de prospectos, folders, catálogos",
      "garantiaProdutos": "Garantia mínima exigida",
      "prazosChave": {
        "propostaFinal": "2 horas após convocação",
        "documentacao": "2 horas após convocação",
        "regularizacaoFiscalMEEPP": "5 dias úteis (prorrogável)"
      },
      "desclassificacaoImediata": [
        "Lance inexequível",
        "Documentação incompleta",
        "Não envio de proposta final no prazo"
      ],
      "clausulasAbusivas": [
        "Taxa de plataforma eletrônica (questionar legalidade)"
      ],
      "exigenciasOcultas": [
        "Manutenção da habilitação durante vigência do contrato"
      ],
      "estrategiasMEEPP": "Táticas específicas para micro e pequenas empresas",
      "checklistParticipacao": [
        "Credenciamento no sistema",
        "Envio proposta inicial",
        "Sessão pública de lances"
      ]
    }
  }
}

INSTRUÇÕES CRÍTICAS:
1. Extraia TODAS as informações disponíveis no edital com MÁXIMO DETALHAMENTO
2. Use citações LITERAIS do edital sempre que possível
3. Inclua números de páginas e cláusulas quando mencionar riscos ou exigências
4. Para campos sem informação, use "N/A" ou null, NUNCA omita o campo
5. Seja MINUCIOSO em todos os 8 blocos - este JSON será usado por advogados
6. TODOS os items do edital devem estar no array "items" com especificações COMPLETAS
7. Extraia valores monetários no formato "R$ X.XXX,XX"
8. Responda APENAS JSON válido, sem texto adicional`;

    // Usar texto completo do edital (sem cortar)
    // O modelo gpt-4o-mini suporta até ~128k tokens de contexto
    // Para garantir que tudo seja processado, enviamos o texto completo
    const MAX_TEXT_LENGTH = 200000; // ~200k caracteres (bem abaixo do limite do modelo)
    const textToProcess = text.length > MAX_TEXT_LENGTH 
      ? text.slice(0, MAX_TEXT_LENGTH) + "\n\n[... texto truncado por tamanho excessivo ...]"
      : text;
    
    const userPrompt = customPrompt?.userPromptTemplate
      ? customPrompt.userPromptTemplate.replace("{{TEXT}}", textToProcess)
      : `Extraia as informações do seguinte edital de licitação:\n\n${textToProcess}`;

    // Garante que a mensagem menciona 'json' para compatibilidade com response_format json_object
    let systemPromptWithJson = systemPrompt.toLowerCase().includes("json")
      ? systemPrompt
      : `${systemPrompt}\n\nIMPORTANTE: Responda APENAS em formato JSON válido, sem texto adicional antes ou depois do JSON.`;

    // Quando skipItems=true, instrui o modelo a não gerar itens e dedicar todos os tokens à análise jurídica
    if (skipItems) {
      systemPromptWithJson += `\n\nIMPORTANTE — MODO ANÁLISE JURÍDICA: O campo "items" deve ser retornado como array VAZIO: "items": []. NÃO extraia nem liste itens. A extração de itens será feita em chamada dedicada com tokens exclusivos. Dedique 100% da capacidade de resposta aos 8 blocos da análise jurídica.`;
    }

    const completion = await this.client.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: systemPromptWithJson },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.2,
      max_tokens: 16384, // Máximo do gpt-4o-mini
      response_format: { type: "json_object" },
    }, { timeout: 120000 });
    this.logUsage("PARSE_BID", "gpt-4o-mini", completion.usage);
    
    if (text.length > MAX_TEXT_LENGTH) {
      console.warn(`[llm] texto truncado: ${text.length} → ${MAX_TEXT_LENGTH} caracteres`);
    }

    const raw = completion.choices[0]?.message?.content ?? "{}";

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (parseError) {
      console.warn("[llm] resposta JSON inválida, tentando reparar");
      try {
        parsed = repairPartialJSON(raw);
      } catch (repairError) {
        console.error("[llm] falha ao reparar JSON:", repairError instanceof Error ? repairError.message : String(repairError));
        throw new Error(`Resposta da IA não é JSON válido mesmo após reparo: ${parseError instanceof Error ? parseError.message : String(parseError)}`);
      }
    }

    // Extrair itens de múltiplas possíveis localizações
    // Quando skipItems=true, pula toda a lógica — itens virão da chamada dedicada
    let items: any[] = [];
    if (skipItems) {
      items = [];
    } else if (Array.isArray(parsed.items) && parsed.items.length > 0) {
      items = parsed.items;
    } else if (parsed.analyzeData && Array.isArray(parsed.analyzeData.items) && parsed.analyzeData.items.length > 0) {
      items = parsed.analyzeData.items;
    } else if (parsed.analise?.bloco2_objeto?.items && Array.isArray(parsed.analise.bloco2_objeto.items) && parsed.analise.bloco2_objeto.items.length > 0) {
      items = parsed.analise.bloco2_objeto.items;
    } else if (parsed.bloco2_objeto?.items && Array.isArray(parsed.bloco2_objeto.items) && parsed.bloco2_objeto.items.length > 0) {
      items = parsed.bloco2_objeto.items;
    } else if (parsed.edital?.objeto?.itens && Array.isArray(parsed.edital.objeto.itens) && parsed.edital.objeto.itens.length > 0) {
      items = parsed.edital.objeto.itens;
    } else if (!skipItems) {
      const findItems = (obj: any): any[] => {
        if (Array.isArray(obj)) {
          // Verifica se é um array de itens (objetos com description/descricaoTecnica ou descricao)
          if (obj.length > 0 && typeof obj[0] === 'object' && (obj[0].description || obj[0].descricaoTecnica || obj[0].descricao)) {
            return obj;
          }
        }
        if (typeof obj === 'object' && obj !== null) {
          for (const key of Object.keys(obj)) {
            const found = findItems(obj[key]);
            if (found.length > 0) {
              return found;
            }
          }
        }
        return [];
      };
      items = findItems(parsed);
    }

    // Normaliza itens: mapeia variantes de nome de campo para os campos canônicos
    const normalizedItems = items.map((it: any) => ({
      ...it,
      descricaoTecnica: it.descricaoTecnica || it.descricao || it.item || undefined,
      description: it.description || undefined,
    }));
    
    // Se o JSON contiver "items" no topo, extrair direto
    // Se contiver "analise", extrair os campos estruturados do topo e manter a análise
    const extractedData = {
      orgao: parsed.orgao || parsed.analyzeData?.orgao || parsed.analise?.bloco1_identificacao?.orgao
        || parsed.parecer_tecnico?.identificacao?.cliente
        || parsed.parecer_tecnico?.bloco_1_resumo_executivo?.orgao_licitante
        || "Não identificado",
      numeroProcesso: parsed.numeroProcesso || parsed.analyzeData?.numeroProcesso || parsed.analise?.bloco1_identificacao?.numeroProcesso
        || parsed.parecer_tecnico?.bloco_1_resumo_executivo?.processo_administrativo
        || "",
      numeroEdital: parsed.numeroEdital || parsed.analyzeData?.numeroEdital || parsed.analise?.bloco1_identificacao?.numeroEdital
        || parsed.parecer_tecnico?.identificacao?.assunto
        || parsed.parecer_tecnico?.bloco_1_resumo_executivo?.modalidade_numero
        || "",
      ano: parsed.ano || parsed.analyzeData?.ano || parsed.analise?.bloco1_identificacao?.ano || new Date().getFullYear(),
      title: parsed.title || parsed.analyzeData?.title || parsed.analise?.bloco2_objeto?.resumo
        || parsed.parecer_tecnico?.bloco_1_resumo_executivo?.objeto
        || "Edital",
      description: parsed.description || parsed.analyzeData?.description || parsed.analise?.bloco2_objeto?.descricao
        || parsed.parecer_tecnico?.bloco_1_resumo_executivo?.objeto
        || "",
      dataAbertura: parsed.dataAbertura || parsed.analyzeData?.dataAbertura || parsed.analise?.bloco1_identificacao?.dataAbertura
        || parsed.parecer_tecnico?.bloco_1_resumo_executivo?.data_sessao_publica,
      dataEncerramento: parsed.dataEncerramento || parsed.analyzeData?.dataEncerramento || parsed.analise?.bloco1_identificacao?.dataEncerramento
        || parsed.parecer_tecnico?.bloco_1_resumo_executivo?.data_sessao_publica,
      cnpj: parsed.cnpj
        || parsed.analise?.resumoExecutivo?.cnpj
        || parsed.analise?.bloco1_identificacao?.cnpj
        || parsed.analise?.bloco1_identificacao?.tabelaCompleta?.cnpj
        || null,
      items: normalizedItems,
      analise: parsed.analise || {}
    };
    
    return BidParseSchema.parse(extractedData);
  }

  /**
   * Chamada dedicada exclusivamente à extração de itens.
   * Envia a seção de itens do edital em UMA única chamada com 16 384 tokens
   * de saída — evita o loop de chunks que causava duplicatas de itens.
   *
   * O gpt-4o-mini suporta 128k tokens de contexto, então textos de até
   * ~80 000 caracteres (~20k tokens) são enviados sem cortes.
   */
  async parseItemsOnly(
    text: string,
    onProgress?: (msg: string) => void | Promise<void>,
  ): Promise<Array<Record<string, any>>> {
    if (!this.client) return [];

    // Isola a seção de itens para reduzir tokens de entrada desnecessários
    const focusedText = extractItemsSection(text);

    // gpt-4o-mini: limite de contexto ~128k tokens ≈ 500k chars
    // Usamos 80k chars como teto conservador para deixar espaço à resposta
    const MAX_INPUT_CHARS = 50_000;
    const textToProcess = focusedText.length > MAX_INPUT_CHARS
      ? focusedText.slice(0, MAX_INPUT_CHARS)
      : focusedText;

    await onProgress?.("Extraindo todos os itens do edital...");

    try {
      const completion = await this.client.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [
          {
            role: "system",
            content: `Você extrai TODOS os itens de editais de licitação brasileiros. Retorne SOMENTE JSON com o campo "items" contendo todos os itens encontrados, sem exceção. Formato obrigatório por item: {"numero":"1","codigoCATMAT":"código ou null","descricaoTecnica":"descrição completa e literal conforme o edital","quantidade":10,"unidade":"UN","valorUnitarioEstimado":"R$ 1.000,00","valorTotalEstimado":"R$ 10.000,00"}. Se não houver itens, retorne {"items":[]}.`,
          },
          {
            role: "user",
            content: `Extraia TODOS os itens desta seção do edital:\n\n${textToProcess}`,
          },
        ],
        temperature: 0.1,
        max_tokens: 8192,
        response_format: { type: "json_object" },
      }, { timeout: 60_000 });
      this.logUsage("PARSE_ITEMS", "gpt-4o-mini", completion.usage);

      if (completion.choices[0]?.finish_reason === "length") {
        console.warn("[llm] parseItemsOnly: resposta truncada (finish_reason=length) — alguns itens podem ter sido cortados");
      }

      const raw = completion.choices[0]?.message?.content ?? '{"items":[]}';
      let parsedResult: any;
      try {
        parsedResult = JSON.parse(raw);
      } catch {
        try { parsedResult = repairPartialJSON(raw); } catch { parsedResult = { items: [] }; }
      }

      const items: any[] = Array.isArray(parsedResult.items) ? parsedResult.items : [];
      const seenNumbers = new Set<string>();
      const allItems: Array<Record<string, any>> = [];

      for (const it of items) {
        const num = String(it.numero ?? "").trim();
        if (num && seenNumbers.has(num)) continue;
        if (num) seenNumbers.add(num);
        allItems.push({
          ...it,
          descricaoTecnica: it.descricaoTecnica || it.descricao || it.item || undefined,
          description: it.description || undefined,
        });
      }

      await onProgress?.(`${allItems.length} item(ns) extraídos`);
      return allItems;
    } catch (err) {
      console.error("[llm] parseItemsOnly falhou:", err);
      return [];
    }
  }

  async suggestProduct(params: {
    itemDescription: string;
    catalog: { id: string; name: string; description?: string | null }[];
  }): Promise<SuggestionResult> {
    if (!this.client) {
      return suggestFromCatalog(params);
    }

    const prompt = `Você é um assistente de compras públicas. Aponte somente produtos existentes no catálogo fornecido. Formato JSON: {status, chosenProductId, confidence, candidates:[{productId, reason, confidence}], checklist[], gaps[]}. Não invente IDs.`;
    const catalogList = params.catalog.map((c) => `${c.id} - ${c.name}`).join("\n");
    const completion = await this.client.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: prompt },
        {
          role: "user",
          content: `Item: ${params.itemDescription}\nCatalogo:\n${catalogList}`,
        },
      ],
      temperature: 0.2,
      response_format: { type: "json_object" },
    }, { timeout: 60000 });

    const raw = completion.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(raw);
    const validated = SuggestionSchema.parse(parsed);

    // Safety: block hallucinated IDs
    const catalogIds = new Set(params.catalog.map((c) => c.id));
    if (validated.chosenProductId && !catalogIds.has(validated.chosenProductId)) {
      return suggestFromCatalog(params);
    }

    validated.candidates = validated.candidates.filter((c) => catalogIds.has(c.productId));
    if (!validated.candidates.length) {
      return suggestFromCatalog(params);
    }

    return validated;
  }
}

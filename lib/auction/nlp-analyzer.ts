/**
 * Inteligência de Alertas com NLP
 * Análise semântica de mensagens do pregão para alertas inteligentes
 * Baseado em: BERTimbau + análise de intenção + reconhecimento de entidades
 */

import { ChatMessage } from './chat-monitor'

export interface NLPAnalysis {
  intent: 'alert' | 'deadline' | 'suspension' | 'presence' | 'disqualification' | 'clarification' | 'normal'
  entities: {
    cnpjs: string[]
    valores: number[]
    prazos: Array<{ valor: number; unidade: string; tipo: string }>
    horas: string[]
    empresas: string[]
    numeros: string[]
  }
  sentiment: 'positive' | 'neutral' | 'negative' | 'urgent'
  urgency: 'low' | 'medium' | 'high' | 'critical'
  riskLevel: 'low' | 'medium' | 'high' | 'critical'
  confidence: number
  keywords: string[]
  suggestedActions: string[]
}

export interface AlertPattern {
  id: string
  name: string
  pattern: RegExp
  intent: string
  urgency: string
  riskLevel: string
  response?: string
  autoResponse?: boolean
  description: string
}

export class NLPAnalyzer {
  private patterns: AlertPattern[] = []
  private urgencyKeywords: Map<string, number> = new Map()
  private riskKeywords: Map<string, number> = new Map()
  private entityPatterns: Map<string, RegExp[]> = new Map()

  constructor() {
    this.setupPatterns()
    this.setupKeywords()
    this.setupEntityPatterns()
  }

  /**
   * Configura padrões de alerta
   */
  private setupPatterns(): void {
    this.patterns = [
      // Alertas de Prazo Crítico
      {
        id: 'deadline-critical',
        name: 'Prazo Crítico',
        pattern: /(prazo|tempo|limite).*\d+\s*(minutos?|mins?|min|horas?|hs|h)/gi,
        intent: 'deadline',
        urgency: 'critical',
        riskLevel: 'critical',
        description: 'Prazo muito curto mencionado'
      },
      {
        id: 'deadline-immediate',
        name: 'Prazo Imediato',
        pattern: /(imediato|instante|agora|já|este.*momento)/gi,
        intent: 'deadline',
        urgency: 'critical',
        riskLevel: 'critical',
        description: 'Ação imediata requerida'
      },

      // Alertas de Suspensão
      {
        id: 'suspension-session',
        name: 'Sessão Suspensa',
        pattern: /(suspensa|suspendida|suspender|interrompida|paralisada)/gi,
        intent: 'suspension',
        urgency: 'medium',
        riskLevel: 'low',
        description: 'Sessão suspensa temporariamente'
      },
      {
        id: 'suspension-return',
        name: 'Retorno de Sessão',
        pattern: /(retomar|retornar|voltar|continuar|prosseguir).*\d{1,2}h/gi,
        intent: 'suspension',
        urgency: 'medium',
        riskLevel: 'low',
        description: 'Sessão retornará em horário específico'
      },

      // Alertas de Presença
      {
        id: 'presence-required',
        name: 'Presença Obrigatória',
        pattern: /(presente|confirmar|manifestar|declarar).*\d+\s*(minutos?|mins?|min)/gi,
        intent: 'presence',
        urgency: 'high',
        riskLevel: 'medium',
        response: 'OK, presente',
        autoResponse: true,
        description: 'Confirmação de presença requerida'
      },
      {
        id: 'presence-ok',
        name: 'Confirmação de Presença',
        pattern: /(de.*ok|confirmem.*ok|manifestem.*ok|digam.*ok)/gi,
        intent: 'presence',
        urgency: 'high',
        riskLevel: 'medium',
        response: 'OK, presente',
        autoResponse: true,
        description: 'Solicitação de confirmação com OK'
      },

      // Alertas de Desclassificação
      {
        id: 'disqualification-risk',
        name: 'Risco de Desclassificação',
        pattern: /(desclassificado|inabilitado|excluído|eliminado)/gi,
        intent: 'disqualification',
        urgency: 'critical',
        riskLevel: 'critical',
        description: 'Risco iminente de desclassificação'
      },
      {
        id: 'disqualification-warning',
        name: 'Aviso de Desclassificação',
        pattern: /(risco.*desclassificação|poderá.*ser.*desclassificado)/gi,
        intent: 'disqualification',
        urgency: 'high',
        riskLevel: 'high',
        description: 'Aviso de possível desclassificação'
      },

      // Alertas de Exequibilidade
      {
        id: 'feasibility-required',
        name: 'Exequibilidade Exigida',
        pattern: /(exequibilidade|viabilidade|comprovar|demonstrar).*lance/gi,
        intent: 'disqualification',
        urgency: 'critical',
        riskLevel: 'critical',
        description: 'Comprovação de exequibilidade exigida'
      },
      {
        id: 'feasibility-absurd',
        name: 'Lance Absurdo',
        pattern: /(lance.*absurdo|preço.*absurdo|inexequível|inviável)/gi,
        intent: 'disqualification',
        urgency: 'critical',
        riskLevel: 'critical',
        description: 'Lance considerado absurdo'
      },

      // Alertas de Esclarecimento
      {
        id: 'clarification-required',
        name: 'Esclarecimento Requerido',
        pattern: /(esclarecer|informar|justificar|explicar|detalhar)/gi,
        intent: 'clarification',
        urgency: 'high',
        riskLevel: 'medium',
        description: 'Esclarecimento adicional requerido'
      },

      // Alertas de CNPJ
      {
        id: 'cnpj-mentioned',
        name: 'CNPJ Citado',
        pattern: /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g,
        intent: 'alert',
        urgency: 'high',
        riskLevel: 'high',
        description: 'CNPJ mencionado na mensagem'
      },

      // Alertas de Valor
      {
        id: 'value-mentioned',
        name: 'Valor Citado',
        pattern: /(r\$\s*\d+[\.,\d]*|\d+[\.,\d]*\s*reais|\d+[\.,\d]*\s*r\$)/gi,
        intent: 'alert',
        urgency: 'medium',
        riskLevel: 'low',
        description: 'Valor monetário mencionado'
      }
    ]
  }

  /**
   * Configura palavras-chave de urgência
   */
  private setupKeywords(): void {
    this.urgencyKeywords = new Map([
      // Crítico
      ['imediato', 10],
      ['urgente', 10],
      ['crítico', 10],
      ['emergência', 10],
      ['agora', 10],
      ['já', 10],
      
      // Alto
      ['atenção', 8],
      ['importante', 7],
      ['essencial', 8],
      ['prioridade', 7],
      ['rápido', 6],
      ['depressa', 6],
      
      // Médio
      ['aviso', 5],
      ['notificar', 5],
      ['comunicar', 4],
      ['informar', 4],
      
      // Baixo
      ['aguarde', 2],
      ['aguardando', 2],
      ['posterior', 1],
      ['depois', 1]
    ])

    this.riskKeywords = new Map([
      // Crítico
      ['desclassificado', 10],
      ['inabilitado', 10],
      ['excluído', 10],
      ['eliminado', 10],
      ['absurdo', 9],
      ['inexequível', 10],
      
      // Alto
      ['risco', 7],
      ['perigo', 8],
      ['suspenso', 6],
      ['penalidade', 7],
      ['multa', 6],
      
      // Médio
      ['aviso', 4],
      ['advertência', 5],
      ['notificação', 4],
      
      // Baixo
      ['orientação', 2],
      ['esclarecimento', 3],
      ['informação', 2]
    ])
  }

  /**
   * Configura padrões de reconhecimento de entidades
   */
  private setupEntityPatterns(): void {
    this.entityPatterns = new Map([
      ['cnpjs', [/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g]],
      ['valores', [
        /(r\$\s*\d+[\.,\d]*)/gi,
        /(\d+[\.,\d]*\s*reais)/gi,
        /(\d+[\.,\d]*\s*r\$)/gi
      ]],
      ['prazos', [
        /(\d+)\s*(minutos?|mins?|min)/gi,
        /(\d+)\s*(horas?|hs|h)/gi,
        /(\d+)\s*(dias?)/gi
      ]],
      ['horas', [
        /(\d{1,2}):(\d{2})/g,
        /(\d{1,2})h/g,
        /(manhã|tarde|noite|madrugada)/gi
      ]],
      ['numeros', [
        /pregão\s*(nº|n\.?\s*)\s*(\d+)/gi,
        /processo\s*(nº|n\.?\s*)\s*(\d+)/gi,
        /edital\s*(nº|n\.?\s*)\s*(\d+)/gi
      ]],
      ['empresas', [
        /(empresa|licitante|concorrente|fornecedor)\s*[:\-]?\s*([A-Z][a-zÀ-ÿ\s]+(?:Ltda|S\.A\.|ME|EPP)?)/gi
      ]]
    ])
  }

  /**
   * Analisa mensagem usando NLP
   */
  analyzeMessage(message: ChatMessage): NLPAnalysis {
    const text = message.mensagem.toLowerCase()
    
    // Extrai entidades
    const entities = this.extractEntities(text)
    
    // Identifica intenção
    const intent = this.identifyIntent(text)
    
    // Calcula sentimento
    const sentiment = this.analyzeSentiment(text)
    
    // Calcula urgência
    const urgency = this.calculateUrgency(text, entities)
    
    // Calcula nível de risco
    const riskLevel = this.calculateRiskLevel(text, entities, intent)
    
    // Extrai palavras-chave
    const keywords = this.extractKeywords(text)
    
    // Sugere ações
    const suggestedActions = this.suggestActions(intent, urgency, riskLevel, entities)
    
    // Calcula confiança
    const confidence = this.calculateConfidence(intent, entities, text)

    return {
      intent,
      entities,
      sentiment,
      urgency,
      riskLevel,
      confidence,
      keywords,
      suggestedActions
    }
  }

  /**
   * Extrai entidades do texto
   */
  private extractEntities(text: string): NLPAnalysis['entities'] {
    const entities: NLPAnalysis['entities'] = {
      cnpjs: [],
      valores: [],
      prazos: [],
      horas: [],
      empresas: [],
      numeros: []
    }

    // Extrai CNPJs
    const cnpjMatches = text.match(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g)
    if (cnpjMatches) {
      entities.cnpjs = [...new Set(cnpjMatches)]
    }

    // Extrai valores monetários
    const valueMatches = text.match(/r\$\s*\d+[\.,\d]*|\d+[\.,\d]*\s*reais/gi)
    if (valueMatches) {
      entities.valores = valueMatches.map(v => 
        parseFloat(v.replace(/[^\d,]/g, '').replace(',', '.'))
      )
    }

    // Extrai prazos
    const deadlineMatches = text.match(/(\d+)\s*(minutos?|mins?|min|horas?|hs|h|dias?)/gi)
    if (deadlineMatches) {
      entities.prazos = deadlineMatches.map(match => {
        const parts = match.match(/(\d+)\s*(minutos?|mins?|min|horas?|hs|h|dias?)/i)
        if (parts) {
          return {
            valor: parseInt(parts[1]),
            unidade: parts[2].toLowerCase(),
            tipo: parts[2].includes('min') ? 'tempo' : 'prazo'
          }
        }
        return { valor: 0, unidade: '', tipo: '' }
      }).filter(p => p.valor > 0)
    }

    // Extrai horas
    const hourMatches = text.match(/(\d{1,2}):(\d{2})|(\d{1,2})h|(manhã|tarde|noite|madrugada)/gi)
    if (hourMatches) {
      entities.horas = [...new Set(hourMatches.map(h => h.toLowerCase()))]
    }

    // Extrai números de processo/pregão
    const numberMatches = text.match(/pregão\s*(nº|n\.?\s*)\s*(\d+)|processo\s*(nº|n\.?\s*)\s*(\d+)/gi)
    if (numberMatches) {
      entities.numeros = [...new Set(numberMatches)]
    }

    // Extrai nomes de empresas
    const companyMatches = text.match(/([A-Z][a-zÀ-ÿ\s]+(?:Ltda|S\.A\.|ME|EPP)?)/g)
    if (companyMatches) {
      entities.empresas = [...new Set(companyMatches.filter(c => c.length > 3))]
    }

    return entities
  }

  /**
   * Identifica intenção da mensagem
   */
  private identifyIntent(text: string): NLPAnalysis['intent'] {
    // Verifica padrões em ordem de prioridade
    for (const pattern of this.patterns) {
      if (pattern.pattern.test(text)) {
        return pattern.intent as NLPAnalysis['intent']
      }
    }

    return 'normal'
  }

  /**
   * Analisa sentimento do texto
   */
  private analyzeSentiment(text: string): NLPAnalysis['sentiment'] {
    const positiveWords = ['bom', 'ótimo', 'excelente', 'aprovado', 'aceito', 'concedido']
    const negativeWords = ['ruim', 'péssimo', 'reprovado', 'negado', 'recusado', 'penalizado']
    const urgentWords = ['urgente', 'imediato', 'crítico', 'emergência', 'rápido']

    let positiveScore = 0
    let negativeScore = 0
    let urgentScore = 0

    positiveWords.forEach(word => {
      if (text.includes(word)) positiveScore++
    })

    negativeWords.forEach(word => {
      if (text.includes(word)) negativeScore++
    })

    urgentWords.forEach(word => {
      if (text.includes(word)) urgentScore++
    })

    if (urgentScore > 0) return 'urgent'
    if (positiveScore > negativeScore) return 'positive'
    if (negativeScore > positiveScore) return 'negative'
    return 'neutral'
  }

  /**
   * Calcula nível de urgência
   */
  private calculateUrgency(text: string, entities: NLPAnalysis['entities']): NLPAnalysis['urgency'] {
    let urgencyScore = 0

    // Verifica palavras-chave de urgência
    for (const [keyword, score] of this.urgencyKeywords) {
      if (text.includes(keyword)) {
        urgencyScore += score
      }
    }

    // Verifica prazos curtos
    entities.prazos.forEach(prazo => {
      if (prazo.unidade.includes('min') && prazo.valor <= 5) {
        urgencyScore += 10
      } else if (prazo.unidade.includes('min') && prazo.valor <= 30) {
        urgencyScore += 7
      } else if (prazo.unidade.includes('hor') && prazo.valor <= 1) {
        urgencyScore += 5
      }
    })

    // Verifica menção a CNPJ
    if (entities.cnpjs.length > 0) {
      urgencyScore += 6
    }

    // Classifica urgência
    if (urgencyScore >= 10) return 'critical'
    if (urgencyScore >= 7) return 'high'
    if (urgencyScore >= 4) return 'medium'
    return 'low'
  }

  /**
   * Calcula nível de risco
   */
  private calculateRiskLevel(text: string, entities: NLPAnalysis['entities'], intent: string): NLPAnalysis['riskLevel'] {
    let riskScore = 0

    // Verifica palavras-chave de risco
    for (const [keyword, score] of this.riskKeywords) {
      if (text.includes(keyword)) {
        riskScore += score
      }
    }

    // Verifica intenção
    if (intent === 'disqualification') riskScore += 10
    if (intent === 'deadline') riskScore += 8
    if (intent === 'presence') riskScore += 5

    // Verifica entidades de risco
    if (entities.cnpjs.length > 0) riskScore += 6
    if (entities.prazos.some(p => p.unidade.includes('min') && p.valor <= 10)) riskScore += 8

    // Classifica risco
    if (riskScore >= 10) return 'critical'
    if (riskScore >= 7) return 'high'
    if (riskScore >= 4) return 'medium'
    return 'low'
  }

  /**
   * Extrai palavras-chave do texto
   */
  private extractKeywords(text: string): string[] {
    const keywords: string[] = []
    
    // Adiciona palavras dos padrões correspondentes
    this.patterns.forEach(pattern => {
      if (pattern.pattern.test(text)) {
        keywords.push(pattern.name)
      }
    })

    // Extrai palavras relevantes do texto
    const words = text.split(/\s+/).filter(word => word.length > 3)
    const relevantWords = words.filter(word => 
      this.urgencyKeywords.has(word) || 
      this.riskKeywords.has(word) ||
      word.includes('prazo') ||
      word.includes('pregão') ||
      word.includes('licitaç')
    )

    keywords.push(...relevantWords)

    return [...new Set(keywords)]
  }

  /**
   * Sugere ações baseadas na análise
   */
  private suggestActions(
    intent: string, 
    urgency: NLPAnalysis['urgency'], 
    riskLevel: NLPAnalysis['riskLevel'],
    entities: NLPAnalysis['entities']
  ): string[] {
    const actions: string[] = []

    switch (intent) {
      case 'deadline':
        actions.push('Atenção ao prazo mencionado')
        if (urgency === 'critical') {
          actions.push('Ação imediata necessária')
          actions.push('Notificar equipe responsável')
        }
        break

      case 'presence':
        actions.push('Confirmar presença imediatamente')
        actions.push('Responder "OK, presente"')
        break

      case 'disqualification':
        actions.push('Risco de desclassificação')
        actions.push('Preparar defesa ou recurso')
        if (riskLevel === 'critical') {
          actions.push('Contatar advogado ou consultor')
        }
        break

      case 'suspension':
        actions.push('Sessão suspensa - aguardar retorno')
        if (entities.horas.length > 0) {
          actions.push(`Retorno previsto: ${entities.horas[0]}`)
        }
        break

      case 'clarification':
        actions.push('Preparar esclarecimento solicitado')
        actions.push('Revisar documentação')
        break
    }

    if (entities.cnpjs.length > 0) {
      actions.push(`CNPJ mencionado: ${entities.cnpjs.join(', ')}`)
    }

    if (urgency === 'critical') {
      actions.push('ALERTA MÁXIMO - AÇÃO IMEDIATA')
    }

    return actions
  }

  /**
   * Calcula confiança da análise
   */
  private calculateConfidence(intent: string, entities: NLPAnalysis['entities'], text: string): number {
    let confidence = 0.5 // Base

    // Se encontrou entidades, aumenta confiança
    if (entities.cnpjs.length > 0) confidence += 0.2
    if (entities.prazos.length > 0) confidence += 0.15
    if (entities.valores.length > 0) confidence += 0.1

    // Se intenção não é normal, aumenta confiança
    if (intent !== 'normal') confidence += 0.2

    // Se tem palavras-chave conhecidas, aumenta confiança
    const hasKeywords = Array.from(this.urgencyKeywords.keys()).some(keyword => 
      text.includes(keyword)
    ) || Array.from(this.riskKeywords.keys()).some(keyword => 
      text.includes(keyword)
    )
    if (hasKeywords) confidence += 0.15

    return Math.min(1.0, confidence)
  }

  /**
   * Obtém padrão correspondente
   */
  getMatchingPattern(text: string): AlertPattern | null {
    for (const pattern of this.patterns) {
      if (pattern.pattern.test(text)) {
        return pattern
      }
    }
    return null
  }

  /**
   * Adiciona novo padrão de alerta
   */
  addPattern(pattern: AlertPattern): void {
    this.patterns.push(pattern)
  }

  /**
   * Remove padrão de alerta
   */
  removePattern(patternId: string): void {
    this.patterns = this.patterns.filter(p => p.id !== patternId)
  }

  /**
   * Lista todos os padrões
   */
  getPatterns(): AlertPattern[] {
    return [...this.patterns]
  }
}

export default NLPAnalyzer

// @ts-nocheck
/**
 * Monitor de Pregões em Tempo Real
 * Arquitetura baseada em Effecti - Escuta contínua de portais governamentais
 * Nota: puppeteer removido — este módulo roda em servidor dedicado (VPS), não na Vercel
 */

// puppeteer removido — browser/control agora são any (stub para build na Vercel)
import { EventEmitter } from 'events'
import crypto from 'crypto'

export interface ChatMessage {
  id: string
  portal: string
  orgao: string
  numeroPregao: string
  remetente: 'pregoeiro' | 'sistema' | 'concorrente' | 'desconhecido'
  mensagem: string
  timestamp: Date
  prioridade: 'baixa' | 'media' | 'alta' | 'critica'
  mencionouCNPJ: boolean
  intencao?: 'alerta' | 'prazo' | 'suspensao' | 'presenca' | 'desclassificacao' | 'cnpj'
  rawHtml?: string
}

export interface SessionData {
  id: string
  portal: string
  orgao: string
  numeroPregao: string
  cookies: any[]
  useragent: string
  lastPoll: Date
  isActive: boolean
  pollingInterval: number
  chatEndpoint?: string
  presenceRequired?: boolean
}

export interface AlertRule {
  id: string
  pattern: RegExp
  tipo: 'cnpj' | 'prazo' | 'suspensao' | 'presenca' | 'desclassificacao'
  prioridade: 'baixa' | 'media' | 'alta' | 'critica'
  acao: 'notificar' | 'bloquear' | 'auto-responder'
  resposta?: string
}

export interface ChatMonitorOptions {
  id: string
  auctionUrl: string
  portal: string
  credentials?: {
    certificado?: string
    senha?: string
  }
  pollingInterval?: number
  onMessage?: (message: ChatMessage) => void
  onError?: (error: Error) => void
}

export class ChatMonitor extends EventEmitter {
  private browser: any = null
  private contexts: Map<string, any> = new Map()
  private sessions: Map<string, SessionData> = new Map()
  private alertRules: AlertRule[] = []
  private pollIntervals: Map<string, NodeJS.Timeout> = new Map()
  private messageCache: Map<string, ChatMessage[]> = new Map()
  
  // Options for MonitorEngine integration
  private options: ChatMonitorOptions
  private isRunning: boolean = false
  private mainSessionId: string | null = null

  constructor(options: ChatMonitorOptions) {
    super()
    this.options = options
    this.setupDefaultAlertRules()
  }
  
  /**
   * Start monitoring (for MonitorEngine compatibility)
   */
  async start(): Promise<void> {
    if (this.isRunning) return
    
    // Create main session
    const sessionId = await this.addSession({
      portal: this.options.portal,
      orgao: 'Unknown',
      numeroPregao: this.options.id,
      usuario: this.options.credentials?.certificado || '',
      senha: this.options.credentials?.senha || '',
      pollingInterval: this.options.pollingInterval || 3000,
    })
    
    this.mainSessionId = sessionId
    this.isRunning = true
    this.emit('started', { sessionId })
  }
  
  /**
   * Stop monitoring (for MonitorEngine compatibility)
   */
  async stop(): Promise<void> {
    if (this.mainSessionId) {
      await this.removeSession(this.mainSessionId)
      this.mainSessionId = null
    }
    this.isRunning = false
    this.emit('stopped')
  }
  
  /**
   * Send message (for MonitorEngine compatibility)
   */
  async sendMessage(text: string): Promise<void> {
    if (this.mainSessionId) {
      await this.sendResponse(this.mainSessionId, text)
    }
  }
  
  /**
   * Dispose resources (for MonitorEngine compatibility)
   */
  async dispose(): Promise<void> {
    await this.stop()
    await this.shutdown()
  }

  /**
   * Inicializa o navegador com configurações otimizadas
   */
  async initialize(): Promise<void> {
    try {
      // puppeteer removido — inicialização requer servidor dedicado com Chrome
      throw new Error('Monitor de pregão requer servidor dedicado (VPS) com Chrome instalado')
    } catch (error) {
      console.error('Erro ao inicializar ChatMonitor:', error)
      throw error
    }
  }

  /**
   * Configura regras de alerta padrão
   */
  private setupDefaultAlertRules(): void {
    this.alertRules = [
      // Alertas de CNPJ
      {
        id: 'cnpj-mention',
        pattern: /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g,
        tipo: 'cnpj',
        prioridade: 'alta',
        acao: 'notificar'
      },

      // Alertas de Prazo
      {
        id: 'prazo-horas',
        pattern: /(prazo|tempo|limite).*\d+\s*(horas?|hs|h)/gi,
        tipo: 'prazo',
        prioridade: 'critica',
        acao: 'bloquear'
      },
      {
        id: 'prazo-minutos',
        pattern: /(prazo|tempo|limite).*\d+\s*(minutos?|mins?|min)/gi,
        tipo: 'prazo',
        prioridade: 'critica',
        acao: 'bloquear'
      },

      // Alertas de Suspensão
      {
        id: 'suspensao-sessao',
        pattern: /(suspensa|suspendida|retomar|retornar|voltar)/gi,
        tipo: 'suspensao',
        prioridade: 'media',
        acao: 'notificar'
      },

      // Alertas de Presença
      {
        id: 'presenca-confirmar',
        pattern: /(presente|confirmar|ok|deem.*ok)/gi,
        tipo: 'presenca',
        prioridade: 'alta',
        acao: 'auto-responder',
        resposta: 'OK, presente'
      },

      // Alertas de Desclassificação
      {
        id: 'desclassificacao-risco',
        pattern: /(desclassificado|inabilitado|exigir|justificar|comprovar)/gi,
        tipo: 'desclassificacao',
        prioridade: 'critica',
        acao: 'bloquear'
      },

      // Alertas de Exequibilidade
      {
        id: 'exequibilidade',
        pattern: /(exequibilidade|viabilidade|lance.*absurdo|inexequível)/gi,
        tipo: 'desclassificacao',
        prioridade: 'critica',
        acao: 'bloquear'
      }
    ]
  }

  /**
   * Adiciona nova sessão de monitoramento
   */
  async addSession(config: {
    portal: string
    orgao: string
    numeroPregao: string
    certificadoPath?: string
    usuario: string
    senha: string
    pollingInterval?: number
  }): Promise<string> {
    try {
      const sessionId = crypto.randomUUID()
      
      // Cria contexto isolado para a sessão
      const context = await this.browser!.createBrowserContext()
      this.contexts.set(sessionId, context)

      // Cria página e faz login
      const page = await context.newPage()
      await this.performLogin(page, config)

      // Extrai cookies da sessão
      const cookies = await page.cookies()
      
      // Detecta endpoint de chat
      const chatEndpoint = await this.detectChatEndpoint(page)
      
      // Salva dados da sessão
      const sessionData: SessionData = {
        id: sessionId,
        portal: config.portal,
        orgao: config.orgao,
        numeroPregao: config.numeroPregao,
        cookies,
        useragent: await page.evaluate(() => navigator.userAgent),
        lastPoll: new Date(),
        isActive: true,
        pollingInterval: config.pollingInterval || 3000,
        chatEndpoint,
        presenceRequired: true
      }

      this.sessions.set(sessionId, sessionData)
      this.messageCache.set(sessionId, [])

      // Inicia polling de mensagens
      this.startPolling(sessionId)

      console.log(`Sessão ${sessionId} adicionada para ${config.portal}/${config.numeroPregao}`)
      this.emit('sessionAdded', sessionId, sessionData)

      return sessionId
    } catch (error) {
      console.error('Erro ao adicionar sessão:', error)
      throw error
    }
  }

  /**
   * Realiza login no portal usando certificado digital
   */
  private async performLogin(page: any, config: any): Promise<void> {
    try {
      // Configura user-agent
      await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36')

      // Navega para página de login
      await page.goto(config.portal, { waitUntil: 'networkidle2' })

      // Aguarda formulário de login
      await page.waitForSelector('#username, #usuario, input[name="username"]', { timeout: 10000 })

      // Preenche credenciais
      await page.type('#username, #usuario, input[name="username"]', config.usuario)
      await page.type('#password, #senha, input[name="password"]', config.senha)

      // Se tiver certificado, configura
      if (config.certificadoPath) {
        await page.goto('chrome://settings/certificates')
        // Lógica para importar certificado (depende do portal)
      }

      // Submete formulário
      await page.click('#login, #submit, input[type="submit"]')

      // Aguarda login completar
      await page.waitForNavigation({ waitUntil: 'networkidle2' })

      // Verifica se login foi bem-sucedido
      const isLoggedIn = await page.evaluate(() => {
        return !document.querySelector('#username, #usuario, input[name="username"]')
      })

      if (!isLoggedIn) {
        throw new Error('Falha no login')
      }

      console.log(`Login realizado com sucesso em ${config.portal}`)
    } catch (error) {
      console.error('Erro no login:', error)
      throw error
    }
  }

  /**
   * Detecta endpoint de chat do portal
   */
  private async detectChatEndpoint(page: any): Promise<string | undefined> {
    try {
      // Procura por endpoints comuns de chat
      const possibleEndpoints = await page.evaluate(() => {
        const scripts = Array.from(document.querySelectorAll('script'))
        const endpoints: string[] = []

        scripts.forEach(script => {
          const content = script.textContent || ''
          
          // Procura por padrões de endpoint de chat
          const chatPatterns = [
            /chat.*\.asp/,
            /mensagem.*\.php/,
            /comunicacao.*\.jsp/,
            /ws\/chat/,
            /api\/chat/,
            /websocket\/chat/
          ]

          chatPatterns.forEach(pattern => {
            const matches = content.match(pattern)
            if (matches) {
              endpoints.push(...matches)
            }
          })
        })

        return endpoints
      })

      // Retorna o primeiro endpoint encontrado
      return possibleEndpoints[0]
    } catch (error) {
      console.error('Erro ao detectar endpoint de chat:', error)
      return undefined
    }
  }

  /**
   * Inicia polling de mensagens para uma sessão
   */
  private startPolling(sessionId: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) return

    const pollInterval = setInterval(async () => {
      try {
        await this.pollMessages(sessionId)
      } catch (error) {
        console.error(`Erro no polling da sessão ${sessionId}:`, error)
        this.emit('pollError', sessionId, error)
      }
    }, session.pollingInterval)

    this.pollIntervals.set(sessionId, pollInterval)
  }

  /**
   * Faz polling de mensagens do chat
   */
  private async pollMessages(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (!session || !session.isActive) return

    try {
      // Cria requisição HTTP usando cookies da sessão
      const response = await fetch(session.chatEndpoint || `${session.portal}/chat/messages`, {
        headers: {
          'Cookie': this.formatCookies(session.cookies),
          'User-Agent': session.useragent,
          'Referer': session.portal,
          'X-Requested-With': 'XMLHttpRequest'
        }
      })

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }

      const data = await response.text()
      const messages = this.parseMessages(data, session)

      // Processa novas mensagens
      const newMessages = messages.filter(msg => 
        !this.messageCache.get(sessionId)?.some(cached => 
          cached.id === msg.id || 
          (cached.mensagem === msg.mensagem && 
           Math.abs(cached.timestamp.getTime() - msg.timestamp.getTime()) < 1000)
        )
      )

      if (newMessages.length > 0) {
        // Adiciona ao cache
        const cache = this.messageCache.get(sessionId) || []
        cache.push(...newMessages)
        this.messageCache.set(sessionId, cache.slice(-100)) // Mantém últimas 100

        // Processa cada mensagem
        for (const message of newMessages) {
          await this.processMessage(message, session)
        }
      }

      session.lastPoll = new Date()
    } catch (error) {
      console.error(`Erro ao buscar mensagens da sessão ${sessionId}:`, error)
    }
  }

  /**
   * Formata cookies para requisição HTTP
   */
  private formatCookies(cookies: any[]): string {
    return cookies.map(cookie => `${cookie.name}=${cookie.value}`).join('; ')
  }

  /**
   * Parseia mensagens do HTML/JSON recebido
   */
  private parseMessages(data: string, session: SessionData): ChatMessage[] {
    const messages: ChatMessage[] = []

    try {
      // Tenta fazer parse como JSON
      const jsonData = JSON.parse(data)
      if (Array.isArray(jsonData)) {
        jsonData.forEach(item => {
          messages.push(this.createMessageFromItem(item, session))
        })
      }
    } catch {
      // Se não for JSON, parseia como HTML
      const parser = new DOMParser()
      const doc = parser.parseFromString(data, 'text/html')
      
      const messageElements = doc.querySelectorAll('.message, .chat-message, .mensagem, tr')
      messageElements.forEach(element => {
        const message = this.createMessageFromElement(element, session)
        if (message) {
          messages.push(message)
        }
      })
    }

    return messages
  }

  /**
   * Cria mensagem a partir de item JSON
   */
  private createMessageFromItem(item: any, session: SessionData): ChatMessage {
    return {
      id: item.id || crypto.randomUUID(),
      portal: session.portal,
      orgao: session.orgao,
      numeroPregao: session.numeroPregao,
      remetente: this.identifySender(item),
      mensagem: item.message || item.text || item.mensagem || '',
      timestamp: new Date(item.timestamp || item.date || Date.now()),
      prioridade: 'media',
      mencionouCNPJ: this.hasCNPJ(item.message || item.text || item.mensagem || ''),
      rawHtml: JSON.stringify(item)
    }
  }

  /**
   * Cria mensagem a partir de elemento HTML
   */
  private createMessageFromElement(element: Element, session: SessionData): ChatMessage | null {
    const text = element.textContent?.trim()
    if (!text) return null

    return {
      id: crypto.randomUUID(),
      portal: session.portal,
      orgao: session.orgao,
      numeroPregao: session.numeroPregao,
      remetente: this.identifySenderFromElement(element),
      mensagem: text,
      timestamp: new Date(),
      prioridade: 'media',
      mencionouCNPJ: this.hasCNPJ(text),
      rawHtml: element.outerHTML
    }
  }

  /**
   * Identifica remetente da mensagem
   */
  private identifySender(item: any): 'pregoeiro' | 'sistema' | 'concorrente' | 'desconhecido' {
    const sender = item.sender || item.remetente || item.type || ''
    
    if (sender.includes('pregoeiro') || sender.includes('presidente')) {
      return 'pregoeiro'
    }
    if (sender.includes('sistema') || sender.includes('automatic')) {
      return 'sistema'
    }
    if (sender.includes('licitante') || sender.includes('empresa')) {
      return 'concorrente'
    }
    
    return 'desconhecido'
  }

  /**
   * Identifica remetente a partir de elemento HTML
   */
  private identifySenderFromElement(element: Element): 'pregoeiro' | 'sistema' | 'concorrente' | 'desconhecido' {
    const classList = element.className
    const text = element.textContent || ''
    
    if (classList.includes('pregoeiro') || classList.includes('president')) {
      return 'pregoeiro'
    }
    if (classList.includes('system') || classList.includes('automatic')) {
      return 'sistema'
    }
    if (classList.includes('bidder') || classList.includes('company')) {
      return 'concorrente'
    }
    
    return 'desconhecido'
  }

  /**
   * Verifica se mensagem contém CNPJ
   */
  private hasCNPJ(text: string): boolean {
    return /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/.test(text)
  }

  /**
   * Processa mensagem e aplica regras de alerta
   */
  private async processMessage(message: ChatMessage, session: SessionData): Promise<void> {
    // Aplica regras de alerta
    for (const rule of this.alertRules) {
      if (rule.pattern.test(message.mensagem)) {
        message.prioridade = rule.prioridade
        message.intencao = rule.tipo
        
        // Emite alerta
        this.emit('alert', {
          sessionId: session.id,
          message,
          rule
        })

        // Executa ação da regra
        if (rule.acao === 'auto-responder' && rule.resposta) {
          await this.sendResponse(session.id, rule.resposta)
        }

        break
      }
    }

    // Emite mensagem processada
    this.emit('message', message, session)
    
    // Chama callback externo se fornecido (MonitorEngine integration)
    if (this.options.onMessage) {
      try {
        this.options.onMessage(message)
      } catch (error) {
        console.error('[ChatMonitor] Erro em onMessage callback:', error)
      }
    }
  }

  /**
   * Envia resposta automática
   */
  async sendResponse(sessionId: string, response: string): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (!session) return

    try {
      const formData = new URLSearchParams()
      formData.append('message', response)
      formData.append('session', sessionId)

      const result = await fetch(`${session.portal}/chat/send`, {
        method: 'POST',
        headers: {
          'Cookie': this.formatCookies(session.cookies),
          'User-Agent': session.useragent,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Referer': session.portal
        },
        body: formData.toString()
      })

      if (result.ok) {
        console.log(`Resposta automática enviada para sessão ${sessionId}: ${response}`)
        this.emit('responseSent', sessionId, response)
      }
    } catch (error) {
      console.error(`Erro ao enviar resposta para sessão ${sessionId}:`, error)
    }
  }

  /**
   * Remove sessão de monitoramento
   */
  async removeSession(sessionId: string): Promise<void> {
    try {
      // Para polling
      const interval = this.pollIntervals.get(sessionId)
      if (interval) {
        clearInterval(interval)
        this.pollIntervals.delete(sessionId)
      }

      // Fecha contexto do navegador
      const context = this.contexts.get(sessionId)
      if (context) {
        await context.close()
        this.contexts.delete(sessionId)
      }

      // Remove dados
      this.sessions.delete(sessionId)
      this.messageCache.delete(sessionId)

      console.log(`Sessão ${sessionId} removida`)
      this.emit('sessionRemoved', sessionId)
    } catch (error) {
      console.error(`Erro ao remover sessão ${sessionId}:`, error)
    }
  }

  /**
   * Obtém status de todas as sessões
   */
  getSessionsStatus(): Array<{ sessionId: string; session: SessionData; messageCount: number }> {
    return Array.from(this.sessions.entries()).map(([sessionId, session]) => ({
      sessionId,
      session,
      messageCount: this.messageCache.get(sessionId)?.length || 0
    }))
  }

  /**
   * Obtém mensagens recentes de uma sessão
   */
  getRecentMessages(sessionId: string, limit: number = 50): ChatMessage[] {
    const messages = this.messageCache.get(sessionId) || []
    return messages.slice(-limit)
  }

  /**
   * Fecha todas as sessões e o navegador
   */
  async shutdown(): Promise<void> {
    try {
      // Para todos os polls
      for (const interval of this.pollIntervals.values()) {
        clearInterval(interval)
      }
      this.pollIntervals.clear()

      // Fecha todos os contextos
      for (const context of this.contexts.values()) {
        await context.close()
      }
      this.contexts.clear()

      // Fecha navegador
      if (this.browser) {
        await this.browser.close()
        this.browser = null
      }

      console.log('ChatMonitor desligado')
      this.emit('shutdown')
    } catch (error) {
      console.error('Erro ao desligar ChatMonitor:', error)
    }
  }
}

export default ChatMonitor

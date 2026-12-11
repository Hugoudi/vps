// @ts-nocheck
/**
 * Sistema de Gestão de Sessão e Cookies
 * Gerencia múltiplas sessões de certificado digital em portais governamentais
 * Nota: puppeteer removido — este módulo roda em servidor dedicado (VPS), não na Vercel
 */

// puppeteer removido — browser/control agora são any (stub para build na Vercel)
import crypto from 'crypto'
import fs from 'fs/promises'
import path from 'path'

export interface CertificateData {
  path: string
  password?: string
  ownerName: string
  cnpj: string
  isValid: boolean
  expiryDate: Date
}

export interface PortalSession {
  id: string
  portalUrl: string
  certificate: CertificateData
  cookies: any[]
  useragent: string
  lastActivity: Date
  isActive: boolean
  contextId?: string
  activeBids: string[]
  loginTime: Date
  expiresAt: Date
}

export interface SessionPool {
  maxSessions: number
  activeSessions: number
  availableSessions: string[]
  busySessions: string[]
  sessions: Map<string, PortalSession>
}

export class SessionManager {
  private browser: any = null
  private contexts: Map<string, any> = new Map()
  private sessions: Map<string, PortalSession> = new Map()
  private sessionPool: SessionPool
  private certCache: Map<string, CertificateData> = new Map()
  private cleanupInterval: NodeJS.Timeout

  constructor(maxSessions: number = 10) {
    this.sessionPool = {
      maxSessions,
      activeSessions: 0,
      availableSessions: [],
      busySessions: [],
      sessions: this.sessions
    }

    // Limpa sessões expiradas a cada 5 minutos
    this.cleanupInterval = setInterval(() => {
      this.cleanupExpiredSessions()
    }, 300000)
  }

  /**
   * Inicializa o navegador para gerenciamento de sessões
   */
  async initialize(): Promise<void> {
    try {
      // puppeteer removido — inicialização requer servidor dedicado com Chrome
      throw new Error('SessionManager requer servidor dedicado (VPS) com Chrome instalado')
    } catch (error) {
      console.error('Erro ao inicializar SessionManager:', error)
      throw error
    }
  }

  /**
   * Carrega e valida certificado digital
   */
  async loadCertificate(certPath: string, password?: string): Promise<CertificateData> {
    try {
      // Verifica cache
      const cacheKey = `${certPath}:${password || ''}`
      if (this.certCache.has(cacheKey)) {
        return this.certCache.get(cacheKey)!
      }

      // Verifica se arquivo existe
      await fs.access(certPath)

      // Simula validação de certificado (em produção, usar OpenSSL ou biblioteca específica)
      const certData: CertificateData = {
        path: certPath,
        password,
        ownerName: 'Empresa Demo Ltda',
        cnpj: '12.345.678/0001-90',
        isValid: true,
        expiryDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000) // 1 ano
      }

      // Cacheia certificado
      this.certCache.set(cacheKey, certData)

      return certData
    } catch (error) {
      console.error('Erro ao carregar certificado:', error)
      throw new Error('Certificado inválido ou não encontrado')
    }
  }

  /**
   * Cria nova sessão com certificado digital
   */
  async createSession(config: {
    portalUrl: string
    certificatePath: string
    certificatePassword?: string
    username?: string
    password?: string
  }): Promise<string> {
    try {
      // Verifica limite de sessões
      if (this.sessionPool.activeSessions >= this.sessionPool.maxSessions) {
        throw new Error('Limite máximo de sessões atingido')
      }

      // Carrega certificado
      const certificate = await this.loadCertificate(
        config.certificatePath,
        config.certificatePassword
      )

      if (!certificate.isValid) {
        throw new Error('Certificado inválido ou expirado')
      }

      // Cria contexto isolado
      const context = await this.browser!.createBrowserContext()
      const contextId = crypto.randomUUID()
      this.contexts.set(contextId, context)

      // Configura certificado no contexto
      await this.setupCertificate(context, certificate)

      // Cria página e faz login
      const page = await context.newPage()
      await this.setupPage(page)
      
      const loginSuccess = await this.performLogin(page, config, certificate)
      if (!loginSuccess) {
        await context.close()
        this.contexts.delete(contextId)
        throw new Error('Falha no login no portal')
      }

      // Extrai cookies da sessão
      const cookies = await page.cookies()

      // Cria objeto de sessão
      const sessionId = crypto.randomUUID()
      const session: PortalSession = {
        id: sessionId,
        portalUrl: config.portalUrl,
        certificate,
        cookies,
        useragent: await page.evaluate(() => navigator.userAgent),
        lastActivity: new Date(),
        isActive: true,
        contextId,
        activeBids: [],
        loginTime: new Date(),
        expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000) // 8 horas
      }

      // Salva sessão
      this.sessions.set(sessionId, session)
      this.sessionPool.activeSessions++
      this.sessionPool.availableSessions.push(sessionId)

      await page.close()

      console.log(`Sessão ${sessionId} criada para ${config.portalUrl}`)
      return sessionId
    } catch (error) {
      console.error('Erro ao criar sessão:', error)
      throw error
    }
  }

  /**
   * Configura certificado digital no contexto do navegador
   */
  private async setupCertificate(context: any, certificate: CertificateData): Promise<void> {
    try {
      // Em produção, configurar certificado client SSL
      // Por enquanto, apenas configura headers adicionais
      await context.setExtraHTTPHeaders({
        'X-Certificate-Subject': certificate.ownerName,
        'X-Certificate-CNPJ': certificate.cnpj
      })
    } catch (error) {
      console.error('Erro ao configurar certificado:', error)
    }
  }

  /**
   * Configura página para evitar detecção de automação
   */
  private async setupPage(page: any): Promise<void> {
    // Remove webdriver
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'webdriver', {
        get: () => undefined
      })
    })

    // Configura user-agent realista
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36')

    // Configura viewport
    await page.setViewport({ width: 1366, height: 768 })

    // Configura timezone
    await page.emulateTimezone('America/Sao_Paulo')
  }

  /**
   * Realiza login no portal governamental
   */
  private async performLogin(
    page: any,
    config: any,
    certificate: CertificateData
  ): Promise<boolean> {
    try {
      await page.goto(config.portalUrl, { waitUntil: 'networkidle2', timeout: 30000 })

      // Aguarda formulário de login
      await page.waitForSelector('form', { timeout: 10000 })

      // Se tiver usuário/senha, preenche
      if (config.username && config.password) {
        await page.type('input[name="username"], input[name="usuario"], #username', config.username)
        await page.type('input[name="password"], input[name="senha"], #password', config.password)
      }

      // Submete formulário
      await page.click('button[type="submit"], input[type="submit"]')

      // Aguarda navegação
      await page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 30000 })

      // Verifica se login foi bem-sucedido
      const isLoggedIn = await page.evaluate(() => {
        // Verifica se não está mais na página de login
        const loginForm = document.querySelector('form')
        const hasLogout = document.querySelector('a[href*="logout"], button[onclick*="logout"]')
        
        return !loginForm || !!hasLogout
      })

      return isLoggedIn
    } catch (error) {
      console.error('Erro no login:', error)
      return false
    }
  }

  /**
   * Obtém sessão disponível do pool
   */
  async getAvailableSession(portalUrl: string): Promise<PortalSession | null> {
    // Procura por sessão disponível do mesmo portal
    const availableSession = this.sessionPool.availableSessions.find(sessionId => {
      const session = this.sessions.get(sessionId)
      return session && session.portalUrl === portalUrl && session.isActive
    })

    if (availableSession) {
      const session = this.sessions.get(availableSession)!
      
      // Move para sessões ocupadas
      this.sessionPool.availableSessions = this.sessionPool.availableSessions.filter(id => id !== availableSession)
      this.sessionPool.busySessions.push(availableSession)
      
      // Atualiza última atividade
      session.lastActivity = new Date()
      
      return session
    }

    return null
  }

  /**
   * Libera sessão de volta para o pool
   */
  releaseSession(sessionId: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) return

    // Remove das sessões ocupadas
    this.sessionPool.busySessions = this.sessionPool.busySessions.filter(id => id !== sessionId)
    
    // Adiciona às disponíveis se ainda estiver ativa
    if (session.isActive) {
      this.sessionPool.availableSessions.push(sessionId)
      session.lastActivity = new Date()
    }
  }

  /**
   * Adiciona licitação ativa à sessão
   */
  addActiveBid(sessionId: string, bidNumber: string): void {
    const session = this.sessions.get(sessionId)
    if (session) {
      session.activeBids.push(bidNumber)
      session.lastActivity = new Date()
    }
  }

  /**
   * Remove licitação ativa da sessão
   */
  removeActiveBid(sessionId: string, bidNumber: string): void {
    const session = this.sessions.get(sessionId)
    if (session) {
      session.activeBids = session.activeBids.filter(bid => bid !== bidNumber)
      session.lastActivity = new Date()
    }
  }

  /**
   * Renova sessão antes de expirar
   */
  async renewSession(sessionId: string): Promise<boolean> {
    const session = this.sessions.get(sessionId)
    if (!session) return false

    try {
      const context = this.contexts.get(session.contextId!)
      if (!context) return false

      // Cria nova página e verifica se sessão ainda está válida
      const page = await context.newPage()
      await this.setupPage(page)

      await page.goto(session.portalUrl, { waitUntil: 'networkidle2' })
      
      // Verifica se ainda está logado
      const isLoggedIn = await page.evaluate(() => {
        const hasLogout = document.querySelector('a[href*="logout"], button[onclick*="logout"]')
        return !!hasLogout
      })

      await page.close()

      if (isLoggedIn) {
        // Renova expiração
        session.expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000)
        session.lastActivity = new Date()
        
        console.log(`Sessão ${sessionId} renovada`)
        return true
      } else {
        // Sessão expirou, desativa
        session.isActive = false
        this.releaseSession(sessionId)
        return false
      }
    } catch (error) {
      console.error(`Erro ao renovar sessão ${sessionId}:`, error)
      return false
    }
  }

  /**
   * Limpa sessões expiradas
   */
  private cleanupExpiredSessions(): void {
    const now = new Date()
    
    for (const [sessionId, session] of this.sessions.entries()) {
      if (session.expiresAt < now || !session.isActive) {
        this.removeSession(sessionId)
      }
    }
  }

  /**
   * Remove sessão
   */
  async removeSession(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId)
    if (!session) return

    try {
      // Remove dos pools
      this.sessionPool.availableSessions = this.sessionPool.availableSessions.filter(id => id !== sessionId)
      this.sessionPool.busySessions = this.sessionPool.busySessions.filter(id => id !== sessionId)
      this.sessionPool.activeSessions--

      // Fecha contexto do navegador
      if (session.contextId) {
        const context = this.contexts.get(session.contextId)
        if (context) {
          await context.close()
          this.contexts.delete(session.contextId)
        }
      }

      // Remove sessão
      this.sessions.delete(sessionId)

      console.log(`Sessão ${sessionId} removida`)
    } catch (error) {
      console.error(`Erro ao remover sessão ${sessionId}:`, error)
    }
  }

  /**
   * Obtém status do pool de sessões
   */
  getPoolStatus(): SessionPool {
    return {
      ...this.sessionPool,
      sessions: new Map(this.sessions)
    }
  }

  /**
   * Obtém informações detalhadas das sessões
   */
  getSessionsInfo(): Array<{
    id: string
    portalUrl: string
    certificateOwner: string
    certificateCNPJ: string
    isActive: boolean
    activeBids: string[]
    loginTime: Date
    expiresAt: Date
    lastActivity: Date
  }> {
    return Array.from(this.sessions.values()).map(session => ({
      id: session.id,
      portalUrl: session.portalUrl,
      certificateOwner: session.certificate.ownerName,
      certificateCNPJ: session.certificate.cnpj,
      isActive: session.isActive,
      activeBids: session.activeBids,
      loginTime: session.loginTime,
      expiresAt: session.expiresAt,
      lastActivity: session.lastActivity
    }))
  }

  /**
   * Fecha todas as sessões e o navegador
   */
  async shutdown(): Promise<void> {
    try {
      // Para cleanup
      if (this.cleanupInterval) {
        clearInterval(this.cleanupInterval)
      }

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

      // Limpa dados
      this.sessions.clear()
      this.certCache.clear()
      this.sessionPool.activeSessions = 0
      this.sessionPool.availableSessions = []
      this.sessionPool.busySessions = []

      console.log('SessionManager desligado')
    } catch (error) {
      console.error('Erro ao desligar SessionManager:', error)
    }
  }
}

export default SessionManager

// @ts-nocheck
/**
 * Roteador Central de Mensagens - Redis + WebSockets
 * Unifica mensagens de múltiplos portais e distribui em tempo real
 * Baseado em: socket.io + Redis pub/sub + message queue
 */

import { EventEmitter } from 'events'
import { Server as SocketIOServer } from 'socket.io'
import { Server as HTTPServer } from 'http'
import Redis from 'ioredis'
import crypto from 'crypto'
import ChatMonitor, { ChatMessage } from './chat-monitor'
import SessionManager from './session-manager'

export interface ClientConnection {
  id: string
  userId: string
  organizationId: string
  socketId: string
  connectedAt: Date
  lastActivity: Date
  activeSessions: string[]
  preferences: {
    soundEnabled: boolean
    desktopNotifications: boolean
    alertLevels: string[]
  }
}

export interface MessageQueue {
  id: string
  type: 'chat' | 'alert' | 'system' | 'presence'
  priority: 'low' | 'medium' | 'high' | 'critical'
  data: any
  timestamp: Date
  targetUsers?: string[]
  targetOrganizations?: string[]
  sessionId?: string
  processed: boolean
  retryCount: number
}

export interface RoutingRule {
  id: string
  condition: (message: ChatMessage) => boolean
  action: 'broadcast' | 'private' | 'group' | 'admin'
  target: string[] | string
  priority: number
}

export class MessageRouter extends EventEmitter {
  private redis: Redis | null = null
  private redisSubscriber: Redis | null = null
  private socketIO: SocketIOServer | null = null
  private clients: Map<string, ClientConnection> = new Map()
  private messageQueue: Map<string, MessageQueue> = new Map()
  private routingRules: RoutingRule[] = []
  private chatMonitor: ChatMonitor | null = null
  private sessionManager: SessionManager | null = null
  private processingInterval: NodeJS.Timeout

  constructor() {
    super()
    this.setupDefaultRoutingRules()
    
    // Processa fila de mensagens a cada 100ms
    this.processingInterval = setInterval(() => {
      this.processMessageQueue()
    }, 100)
  }

  /**
   * Inicializa o roteador com Redis e Socket.IO
   */
  async initialize(httpServer?: HTTPServer): Promise<void> {
    try {
      // Conecta ao Redis
      this.redis = new Redis({
        host: process.env.REDIS_HOST || 'localhost',
        port: parseInt(process.env.REDIS_PORT || '6379'),
        retryDelayOnFailover: 100,
        maxRetriesPerRequest: 3
      })

      this.redisSubscriber = new Redis({
        host: process.env.REDIS_HOST || 'localhost',
        port: parseInt(process.env.REDIS_PORT || '6379'),
        retryDelayOnFailover: 100,
        maxRetriesPerRequest: 3
      })

      // Configura Socket.IO
      if (httpServer) {
        this.socketIO = new SocketIOServer(httpServer, {
          cors: {
            origin: process.env.FRONTEND_URL || "*",
            methods: ["GET", "POST"]
          }
        })

        this.setupSocketHandlers()
      }

      // Configura subscrição Redis
      this.setupRedisSubscriptions()

      // Inicializa componentes
      this.chatMonitor = new ChatMonitor()
      this.sessionManager = new SessionManager()

      await this.chatMonitor.initialize()
      await this.sessionManager.initialize()

      // Configura handlers dos componentes
      this.setupComponentHandlers()

      console.log('MessageRouter inicializado com sucesso')
      this.emit('initialized')
    } catch (error) {
      console.error('Erro ao inicializar MessageRouter:', error)
      throw error
    }
  }

  /**
   * Configura handlers do Socket.IO
   */
  private setupSocketHandlers(): void {
    if (!this.socketIO) return

    this.socketIO.on('connection', (socket) => {
      console.log(`Cliente conectado: ${socket.id}`)

      // Handler de autenticação
      socket.on('authenticate', async (data) => {
        try {
          const { userId, organizationId, token } = data
          
          // Valida token (implementar validação JWT)
          const isValid = await this.validateToken(token)
          
          if (isValid) {
            const client: ClientConnection = {
              id: crypto.randomUUID(),
              userId,
              organizationId,
              socketId: socket.id,
              connectedAt: new Date(),
              lastActivity: new Date(),
              activeSessions: [],
              preferences: {
                soundEnabled: true,
                desktopNotifications: true,
                alertLevels: ['high', 'critical']
              }
            }

            this.clients.set(socket.id, client)
            
            // Adiciona à sala específica do usuário
            socket.join(`user:${userId}`)
            socket.join(`org:${organizationId}`)

            socket.emit('authenticated', { success: true, clientId: client.id })
            console.log(`Cliente ${socket.id} autenticado como ${userId}`)
          } else {
            socket.emit('authenticated', { success: false, error: 'Token inválido' })
          }
        } catch (error) {
          console.error('Erro na autenticação:', error)
          socket.emit('authenticated', { success: false, error: 'Erro interno' })
        }
      })

      // Handler de preferências
      socket.on('updatePreferences', (preferences) => {
        const client = this.clients.get(socket.id)
        if (client) {
          client.preferences = { ...client.preferences, ...preferences }
          client.lastActivity = new Date()
        }
      })

      // Handler de resposta rápida
      socket.on('sendResponse', async (data) => {
        try {
          const { sessionId, message } = data
          if (this.chatMonitor) {
            await this.chatMonitor.sendResponse(sessionId, message)
          }
        } catch (error) {
          console.error('Erro ao enviar resposta:', error)
          socket.emit('error', { message: 'Erro ao enviar resposta' })
        }
      })

      // Handler de desconexão
      socket.on('disconnect', () => {
        const client = this.clients.get(socket.id)
        if (client) {
          console.log(`Cliente desconectado: ${client.userId}`)
          this.clients.delete(socket.id)
        }
      })
    })
  }

  /**
   * Configura subscrições do Redis
   */
  private setupRedisSubscriptions(): void {
    if (!this.redisSubscriber) return

    this.redisSubscriber.subscribe('chat-messages', 'alerts', 'system-messages')

    this.redisSubscriber.on('message', (channel, message) => {
      try {
        const data = JSON.parse(message)
        
        switch (channel) {
          case 'chat-messages':
            this.handleChatMessage(data)
            break
          case 'alerts':
            this.handleAlert(data)
            break
          case 'system-messages':
            this.handleSystemMessage(data)
            break
        }
      } catch (error) {
        console.error('Erro ao processar mensagem Redis:', error)
      }
    })
  }

  /**
   * Configura handlers dos componentes
   */
  private setupComponentHandlers(): void {
    if (!this.chatMonitor || !this.sessionManager) return

    // Handler de mensagens do ChatMonitor
    this.chatMonitor.on('message', (message: ChatMessage, session) => {
      this.queueMessage({
        id: crypto.randomUUID(),
        type: 'chat',
        priority: this.mapPriorityToQueue(message.prioridade),
        data: { message, session },
        timestamp: new Date(),
        sessionId: session.id,
        processed: false,
        retryCount: 0
      })
    })

    // Handler de alertas do ChatMonitor
    this.chatMonitor.on('alert', (data) => {
      this.queueMessage({
        id: crypto.randomUUID(),
        type: 'alert',
        priority: 'critical',
        data,
        timestamp: new Date(),
        sessionId: data.sessionId,
        processed: false,
        retryCount: 0
      })
    })
  }

  /**
   * Configura regras de roteamento padrão
   */
  private setupDefaultRoutingRules(): void {
    this.routingRules = [
      // Mensagens críticas vão para todos
      {
        id: 'critical-broadcast',
        condition: (msg) => msg.prioridade === 'critica',
        action: 'broadcast',
        target: 'all',
        priority: 1
      },
      
      // Mensagens com CNPJ vão para grupo específico
      {
        id: 'cnpj-target',
        condition: (msg) => msg.mencionouCNPJ,
        action: 'group',
        target: 'cnpj-watchers',
        priority: 2
      },
      
      // Mensagens de presença vão automático
      {
        id: 'presence-auto',
        condition: (msg) => msg.intencao === 'presenca',
        action: 'private',
        target: 'auto-responder',
        priority: 3
      }
    ]
  }

  /**
   * Adiciona mensagem à fila de processamento
   */
  private queueMessage(message: MessageQueue): void {
    this.messageQueue.set(message.id, message)
    
    // Publica no Redis para outros processos
    if (this.redis) {
      this.redis.publish('chat-messages', JSON.stringify(message))
    }
  }

  /**
   * Processa fila de mensagens
   */
  private async processMessageQueue(): Promise<void> {
    const messages = Array.from(this.messageQueue.values())
      .filter(msg => !msg.processed)
      .sort((a, b) => {
        // Ordena por prioridade e timestamp
        const priorityOrder = { critical: 4, high: 3, medium: 2, low: 1 }
        const aPriority = priorityOrder[a.priority] || 0
        const bPriority = priorityOrder[b.priority] || 0
        
        if (aPriority !== bPriority) {
          return bPriority - aPriority
        }
        
        return a.timestamp.getTime() - b.timestamp.getTime()
      })
      .slice(0, 10) // Processa no máximo 10 mensagens por ciclo

    for (const message of messages) {
      try {
        await this.processMessage(message)
        message.processed = true
        this.messageQueue.delete(message.id)
      } catch (error) {
        console.error(`Erro ao processar mensagem ${message.id}:`, error)
        message.retryCount++
        
        if (message.retryCount > 3) {
          this.messageQueue.delete(message.id)
        }
      }
    }
  }

  /**
   * Processa mensagem individual
   */
  private async processMessage(message: MessageQueue): Promise<void> {
    switch (message.type) {
      case 'chat':
        await this.processChatMessage(message)
        break
      case 'alert':
        await this.processAlertMessage(message)
        break
      case 'system':
        await this.processSystemMessage(message)
        break
      case 'presence':
        await this.processPresenceMessage(message)
        break
    }
  }

  /**
   * Processa mensagem de chat
   */
  private async processChatMessage(message: MessageQueue): Promise<void> {
    const { message: chatMessage, session } = message.data
    
    // Aplica regras de roteamento
    for (const rule of this.routingRules) {
      if (rule.condition(chatMessage)) {
        await this.routeMessage(message, rule)
        break
      }
    }

    // Se nenhuma regra correspondeu, envia broadcast
    if (!this.routingRules.some(rule => rule.condition(chatMessage))) {
      await this.broadcastMessage(chatMessage)
    }
  }

  /**
   * Processa mensagem de alerta
   */
  private async processAlertMessage(message: MessageQueue): Promise<void> {
    const alert = message.data
    
    // Envia para todos os clientes conectados
    if (this.socketIO) {
      this.socketIO.emit('alert', {
        type: 'alert',
        data: alert,
        timestamp: new Date()
      })
    }

    // Publica no Redis
    if (this.redis) {
      await this.redis.publish('alerts', JSON.stringify(alert))
    }
  }

  /**
   * Processa mensagem de sistema
   */
  private async processSystemMessage(message: MessageQueue): Promise<void> {
    const systemMessage = message.data
    
    // Envia para administradores
    if (this.socketIO) {
      this.socketIO.to('admins').emit('system', {
        type: 'system',
        data: systemMessage,
        timestamp: new Date()
      })
    }
  }

  /**
   * Processa mensagem de presença
   */
  private async processPresenceMessage(message: MessageQueue): Promise<void> {
    const { sessionId, response } = message.data
    
    // Envia resposta automática
    if (this.chatMonitor && response) {
      await this.chatMonitor.sendResponse(sessionId, response)
    }
  }

  /**
   * Roteia mensagem baseado na regra
   */
  private async routeMessage(message: MessageQueue, rule: RoutingRule): Promise<void> {
    const chatMessage = message.data.message

    switch (rule.action) {
      case 'broadcast':
        await this.broadcastMessage(chatMessage)
        break
      case 'private':
        await this.sendPrivateMessage(chatMessage, rule.target as string)
        break
      case 'group':
        await this.sendGroupMessage(chatMessage, rule.target as string)
        break
      case 'admin':
        await this.sendAdminMessage(chatMessage)
        break
    }
  }

  /**
   * Envia mensagem para todos os clientes
   */
  private async broadcastMessage(message: ChatMessage): Promise<void> {
    if (!this.socketIO) return

    this.socketIO.emit('chatMessage', {
      type: 'chat',
      data: message,
      timestamp: new Date()
    })
  }

  /**
   * Envia mensagem para cliente específico
   */
  private async sendPrivateMessage(message: ChatMessage, targetUserId: string): Promise<void> {
    if (!this.socketIO) return

    this.socketIO.to(`user:${targetUserId}`).emit('chatMessage', {
      type: 'chat',
      data: message,
      timestamp: new Date(),
      private: true
    })
  }

  /**
   * Envia mensagem para grupo
   */
  private async sendGroupMessage(message: ChatMessage, groupName: string): Promise<void> {
    if (!this.socketIO) return

    this.socketIO.to(`group:${groupName}`).emit('chatMessage', {
      type: 'chat',
      data: message,
      timestamp: new Date(),
      group: groupName
    })
  }

  /**
   * Envia mensagem para administradores
   */
  private async sendAdminMessage(message: ChatMessage): Promise<void> {
    if (!this.socketIO) return

    this.socketIO.to('admins').emit('adminMessage', {
      type: 'admin',
      data: message,
      timestamp: new Date()
    })
  }

  /**
   * Valida token JWT
   */
  private async validateToken(token: string): Promise<boolean> {
    try {
      // Implementar validação JWT real
      // Por enquanto, apenas verifica formato
      return token.length > 20
    } catch (error) {
      return false
    }
  }

  /**
   * Mapeia prioridade de mensagem para prioridade da fila
   */
  private mapPriorityToQueue(priority: string): 'low' | 'medium' | 'high' | 'critical' {
    switch (priority) {
      case 'critica': return 'critical'
      case 'alta': return 'high'
      case 'media': return 'medium'
      case 'baixa': return 'low'
      default: return 'medium'
    }
  }

  /**
   * Obtém estatísticas do roteador
   */
  getRouterStats(): {
    connectedClients: number
    queuedMessages: number
    processedMessages: number
    activeRules: number
    redisConnected: boolean
    socketIOConnected: boolean
  } {
    return {
      connectedClients: this.clients.size,
      queuedMessages: this.messageQueue.size,
      processedMessages: Array.from(this.messageQueue.values()).filter(msg => msg.processed).length,
      activeRules: this.routingRules.length,
      redisConnected: this.redis?.status === 'ready',
      socketIOConnected: !!this.socketIO
    }
  }

  /**
   * Adiciona nova regra de roteamento
   */
  addRoutingRule(rule: RoutingRule): void {
    this.routingRules.push(rule)
    // Ordena por prioridade
    this.routingRules.sort((a, b) => a.priority - b.priority)
  }

  /**
   * Remove regra de roteamento
   */
  removeRoutingRule(ruleId: string): void {
    this.routingRules = this.routingRules.filter(rule => rule.id !== ruleId)
  }

  /**
   * Desliga o roteador
   */
  async shutdown(): Promise<void> {
    try {
      // Para processamento
      if (this.processingInterval) {
        clearInterval(this.processingInterval)
      }

      // Desconecta Redis
      if (this.redis) {
        await this.redis.quit()
      }
      if (this.redisSubscriber) {
        await this.redisSubscriber.quit()
      }

      // Desconecta Socket.IO
      if (this.socketIO) {
        this.socketIO.close()
      }

      // Desliga componentes
      if (this.chatMonitor) {
        await this.chatMonitor.shutdown()
      }
      if (this.sessionManager) {
        await this.sessionManager.shutdown()
      }

      console.log('MessageRouter desligado')
    } catch (error) {
      console.error('Erro ao desligar MessageRouter:', error)
    }
  }
}

export default MessageRouter

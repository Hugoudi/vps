/**
 * Monitor Engine - Core do sistema de monitoramento de pregões
 * 
 * Arquitetura:
 * 1. MonitorEngine: Orquestra múltiplos ChatMonitors
 * 2. Redis: Fila de mensagens e estado compartilhado
 * 3. WebSocket: Alertas em tempo real para clientes
 * 
 * Similar ao Effecti: monitoramento contínuo, alertas instantâneos, respostas automáticas
 */

import { ChatMonitor, ChatMessage } from "./chat-monitor";
import { NLPAnalyzer } from "./nlp-analyzer";
import { logger } from "@/lib/logger";

export interface MonitorConfig {
  id: string;
  userId: string;
  organizationId: string;
  auctionUrl: string;
  portal: "comprasnet" | "licitacoes-e" | "siasg" | "outro";
  credentials?: {
    certificado?: string;
    senha?: string;
  };
  alertRules: AlertRule[];
  autoReply: boolean;
  keywords: string[];
  createdAt: Date;
  expiresAt: Date;
}

export interface AlertRule {
  id: string;
  name: string;
  pattern: string | RegExp;
  type: "keyword" | "regex" | "nlp_intent";
  priority: "low" | "medium" | "high" | "critical";
  action: "notify" | "auto_reply" | "alert_sound";
  autoReplyMessage?: string;
  enabled: boolean;
}

export interface MonitorAlert {
  id: string;
  monitorId: string;
  messageId: string;
  timestamp: Date;
  severity: "info" | "warning" | "critical";
  title: string;
  description: string;
  message?: ChatMessage;
  suggestedAction?: string;
  metadata: {
    orgao?: string;
    pregao?: string;
    lote?: string;
    item?: string;
  };
}

export interface MonitorStatus {
  id: string;
  state: "idle" | "connecting" | "monitoring" | "error" | "disconnected";
  lastMessageAt?: Date;
  messagesCount: number;
  alertsCount: number;
  errorsCount: number;
  error?: string;
  uptime: number; // segundos
}

/**
 * Motor principal de monitoramento
 * Gerencia múltiplas instâncias de ChatMonitor
 */
export class MonitorEngine {
  private monitors: Map<string, ChatMonitor> = new Map();
  private statuses: Map<string, MonitorStatus> = new Map();
  private nlpAnalyzer: NLPAnalyzer;
  private alertCallbacks: ((alert: MonitorAlert) => void)[] = [];
  private statusCallbacks: ((status: MonitorStatus) => void)[] = [];

  constructor() {
    this.nlpAnalyzer = new NLPAnalyzer();
    logger.info("[MonitorEngine] Inicializado");
  }

  /**
   * Inicia um novo monitoramento
   */
  async startMonitor(config: MonitorConfig): Promise<boolean> {
    try {
      logger.info({ monitorId: config.id }, "[MonitorEngine] Iniciando monitor");

      // Verifica se já existe
      if (this.monitors.has(config.id)) {
        logger.warn({ monitorId: config.id }, "[MonitorEngine] Monitor já existe");
        return false;
      }

      // Cria instância do ChatMonitor
      const chatMonitor = new ChatMonitor({
        id: config.id,
        auctionUrl: config.auctionUrl,
        portal: config.portal,
        credentials: config.credentials,
        pollingInterval: 3000, // 3 segundos como Effecti
        onMessage: (msg) => this.handleMessage(config, msg),
        onError: (err) => this.handleError(config.id, err),
      });

      // Inicializa
      await chatMonitor.initialize();
      await chatMonitor.start();

      this.monitors.set(config.id, chatMonitor);
      this.statuses.set(config.id, {
        id: config.id,
        state: "monitoring",
        messagesCount: 0,
        alertsCount: 0,
        errorsCount: 0,
        uptime: 0,
      });

      // Inicia timer de uptime
      this.startUptimeCounter(config.id);

      logger.info({ monitorId: config.id }, "[MonitorEngine] Monitor iniciado");
      return true;
    } catch (error) {
      logger.error({ monitorId: config.id, error }, "[MonitorEngine] Erro ao iniciar monitor");
      this.statuses.set(config.id, {
        id: config.id,
        state: "error",
        messagesCount: 0,
        alertsCount: 0,
        errorsCount: 1,
        uptime: 0,
        error: error instanceof Error ? error.message : "Erro desconhecido",
      });
      return false;
    }
  }

  /**
   * Para um monitoramento
   */
  async stopMonitor(monitorId: string): Promise<boolean> {
    const monitor = this.monitors.get(monitorId);
    if (!monitor) return false;

    try {
      await monitor.stop();
      await monitor.dispose();
      this.monitors.delete(monitorId);
      this.statuses.delete(monitorId);
      logger.info({ monitorId }, "[MonitorEngine] Monitor parado");
      return true;
    } catch (error) {
      logger.error({ monitorId, error }, "[MonitorEngine] Erro ao parar monitor");
      return false;
    }
  }

  /**
   * Processa mensagem recebida
   */
  private async handleMessage(config: MonitorConfig, message: ChatMessage): Promise<void> {
    const status = this.statuses.get(config.id);
    if (status) {
      status.messagesCount++;
      status.lastMessageAt = new Date();
    }

    // Análise NLP
    const analysis = this.nlpAnalyzer.analyzeMessage(message);

    // Verifica regras de alerta
    for (const rule of config.alertRules) {
      if (!rule.enabled) continue;

      const shouldAlert = this.checkRule(rule, message, analysis);
      if (shouldAlert) {
        const alert = this.createAlert(config, message, rule, analysis);
        this.notifyAlert(alert);

        if (status) status.alertsCount++;

        // Auto-resposta se configurado
        if (rule.action === "auto_reply" && rule.autoReplyMessage && config.autoReply) {
          await this.sendAutoReply(config, message, rule.autoReplyMessage);
        }
      }
    }

    // Notifica todos os listeners de status
    if (status) {
      this.notifyStatus(status);
    }
  }

  /**
   * Verifica se uma regra deve disparar alerta
   */
  private checkRule(rule: AlertRule, message: ChatMessage, analysis: any): boolean {
    switch (rule.type) {
      case "keyword":
        return message.mensagem.toLowerCase().includes((rule.pattern as string).toLowerCase());
      
      case "regex":
        const regex = new RegExp(rule.pattern as string, "i");
        return regex.test(message.mensagem);
      
      case "nlp_intent":
        return analysis.intent === rule.pattern || analysis.urgency === rule.pattern;
      
      default:
        return false;
    }
  }

  /**
   * Cria objeto de alerta
   */
  private createAlert(
    config: MonitorConfig,
    message: ChatMessage,
    rule: AlertRule,
    analysis: any
  ): MonitorAlert {
    return {
      id: `alert_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      monitorId: config.id,
      messageId: message.id,
      timestamp: new Date(),
      severity: this.mapPriorityToSeverity(rule.priority),
      title: `Alerta: ${rule.name}`,
      description: message.mensagem.substring(0, 200),
      message,
      suggestedAction: analysis.suggestedAction || analysis.action,
      metadata: {
        orgao: message.orgao,
        pregao: message.numeroPregao,
      },
    };
  }

  /**
   * Envia resposta automática
   */
  private async sendAutoReply(
    config: MonitorConfig,
    message: ChatMessage,
    replyText: string
  ): Promise<void> {
    const monitor = this.monitors.get(config.id);
    if (!monitor) return;

    try {
      await monitor.sendMessage(replyText);
      logger.info({ monitorId: config.id, replyText }, "[MonitorEngine] Auto-resposta enviada");
    } catch (error) {
      logger.error({ monitorId: config.id, error }, "[MonitorEngine] Erro ao enviar auto-resposta");
    }
  }

  /**
   * Trata erros do monitor
   */
  private handleError(monitorId: string, error: Error): void {
    const status = this.statuses.get(monitorId);
    if (status) {
      status.errorsCount++;
      status.error = error.message;
      status.state = "error";
      this.notifyStatus(status);
    }
    logger.error({ monitorId, error }, "[MonitorEngine] Erro no monitor");
  }

  /**
   * Mapeia prioridade para severidade
   */
  private mapPriorityToSeverity(priority: AlertRule["priority"]): MonitorAlert["severity"] {
    switch (priority) {
      case "critical": return "critical";
      case "high": return "warning";
      case "medium": return "info";
      case "low": return "info";
      default: return "info";
    }
  }

  /**
   * Contador de uptime
   */
  private startUptimeCounter(monitorId: string): void {
    const interval = setInterval(() => {
      const status = this.statuses.get(monitorId);
      if (!status || status.state === "disconnected" || status.state === "error") {
        clearInterval(interval);
        return;
      }
      status.uptime++;
    }, 1000);
  }

  // ===== PUBLIC API =====

  /**
   * Retorna status de um monitor
   */
  getStatus(monitorId: string): MonitorStatus | undefined {
    return this.statuses.get(monitorId);
  }

  /**
   * Retorna todos os monitores ativos
   */
  getActiveMonitors(): MonitorStatus[] {
    return Array.from(this.statuses.values());
  }

  /**
   * Registra callback para alertas
   */
  onAlert(callback: (alert: MonitorAlert) => void): void {
    this.alertCallbacks.push(callback);
  }

  /**
   * Registra callback para status
   */
  onStatus(callback: (status: MonitorStatus) => void): void {
    this.statusCallbacks.push(callback);
  }

  /**
   * Remove callbacks
   */
  offAlert(callback: (alert: MonitorAlert) => void): void {
    this.alertCallbacks = this.alertCallbacks.filter(cb => cb !== callback);
  }

  /**
   * Notifica listeners de alerta
   */
  private notifyAlert(alert: MonitorAlert): void {
    this.alertCallbacks.forEach(cb => {
      try {
        cb(alert);
      } catch (error) {
        logger.error({ error }, "[MonitorEngine] Erro em callback de alerta");
      }
    });
  }

  /**
   * Notifica listeners de status
   */
  private notifyStatus(status: MonitorStatus): void {
    this.statusCallbacks.forEach(cb => {
      try {
        cb(status);
      } catch (error) {
        logger.error({ error }, "[MonitorEngine] Erro em callback de status");
      }
    });
  }

  /**
   * Limpa todos os monitores
   */
  async dispose(): Promise<void> {
    logger.info("[MonitorEngine] Disposing all monitors");
    const promises = Array.from(this.monitors.keys()).map(id => this.stopMonitor(id));
    await Promise.all(promises);
    this.monitors.clear();
    this.statuses.clear();
    this.alertCallbacks = [];
    this.statusCallbacks = [];
  }
}

// Singleton instance
let globalEngine: MonitorEngine | null = null;

export function getMonitorEngine(): MonitorEngine {
  if (!globalEngine) {
    globalEngine = new MonitorEngine();
  }
  return globalEngine;
}

export function resetMonitorEngine(): void {
  if (globalEngine) {
    globalEngine.dispose();
    globalEngine = null;
  }
}

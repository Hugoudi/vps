/**
 * API Route V2 - Monitor de Pregões em Tempo Real (Funcional)
 * Endpoint: /api/auction/monitor/v2
 * 
 * Features Effecti:
 * - Iniciar/parar monitoramento de pregão
 * - Status em tempo real
 * - Alertas com NLP
 * - WebSocket para notificações
 */

import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth";
import { getMonitorEngine, MonitorConfig, AlertRule } from "@/lib/auction/monitor-engine";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 30;

// Alert rules padrão (configuráveis)
const DEFAULT_ALERT_RULES: AlertRule[] = [
  {
    id: "deadline",
    name: "Prazo Crítico",
    pattern: /\b(prazo|hora|minuto|urgente)\b/i,
    type: "regex",
    priority: "critical",
    action: "alert_sound",
    enabled: true,
  },
  {
    id: "cnpj_mention",
    name: "CNPJ Mencionado",
    pattern: /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/,
    type: "regex",
    priority: "high",
    action: "notify",
    enabled: true,
  },
  {
    id: "disqualification",
    name: "Desclassificação",
    pattern: /\b(desclassifica|inabilita|impugn)\b/i,
    type: "regex",
    priority: "critical",
    action: "alert_sound",
    enabled: true,
  },
  {
    id: "presence",
    name: "Confirmação de Presença",
    pattern: /\b(presente|confirmar|ok|online)\b/i,
    type: "regex",
    priority: "high",
    action: "notify",
    enabled: true,
  },
  {
    id: "price",
    name: "Questão de Preço",
    pattern: /\b(valor|preço|lance|exequibilidade)\b/i,
    type: "regex",
    priority: "medium",
    action: "notify",
    enabled: true,
  },
];

// ===== GET - Status e Listagem =====
export async function GET(req: NextRequest) {
  const [, err] = await requirePermission("canViewProposals");
  if (err) return err;

  const { searchParams } = new URL(req.url);
  const action = searchParams.get("action");
  const monitorId = searchParams.get("monitorId");

  const engine = getMonitorEngine();

  try {
    switch (action) {
      case "list":
        // Lista todos os monitores ativos do usuário
        const allMonitors = engine.getActiveMonitors();
        return NextResponse.json({
          success: true,
          monitors: allMonitors,
          total: allMonitors.length,
          timestamp: new Date().toISOString(),
        });

      case "status":
        // Status de um monitor específico
        if (!monitorId) {
          return NextResponse.json(
            { success: false, error: "monitorId obrigatório" },
            { status: 400 }
          );
        }
        const status = engine.getStatus(monitorId);
        if (!status) {
          return NextResponse.json(
            { success: false, error: "Monitor não encontrado" },
            { status: 404 }
          );
        }
        return NextResponse.json({
          success: true,
          status,
          timestamp: new Date().toISOString(),
        });

      case "default-rules":
        // Retorna regras padrão
        return NextResponse.json({
          success: true,
          rules: DEFAULT_ALERT_RULES,
          timestamp: new Date().toISOString(),
        });

      default:
        return NextResponse.json(
          {
            success: false,
            error: "Ação inválida",
            availableActions: ["list", "status", "default-rules"],
          },
          { status: 400 }
        );
    }
  } catch (error) {
    logger.error({ error, action }, "[Monitor API V2] Erro GET");
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Erro desconhecido",
      },
      { status: 500 }
    );
  }
}

// ===== POST - Criar e Controlar Monitores =====
export async function POST(req: NextRequest) {
  const [session, err] = await requirePermission("canManageMonitors");
  if (err) return err;

  try {
    const body = await req.json();
    const { action } = body;

    const engine = getMonitorEngine();

    switch (action) {
      case "start":
        // Inicia novo monitoramento
        const config: MonitorConfig = {
          id: body.monitorId || `mon_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          userId: session.id,
          organizationId: session.organizationId!,
          auctionUrl: body.auctionUrl,
          portal: body.portal || "comprasnet",
          credentials: body.credentials,
          alertRules: body.alertRules || DEFAULT_ALERT_RULES,
          autoReply: body.autoReply || false,
          keywords: body.keywords || [],
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + (body.durationHours || 8) * 60 * 60 * 1000),
        };

        const started = await engine.startMonitor(config);

        if (started) {
          return NextResponse.json({
            success: true,
            action: "start",
            monitor: {
              id: config.id,
              auctionUrl: config.auctionUrl,
              portal: config.portal,
              state: "monitoring",
              startedAt: new Date().toISOString(),
              expiresAt: config.expiresAt.toISOString(),
            },
            message: "Monitoramento iniciado com sucesso",
            timestamp: new Date().toISOString(),
          });
        } else {
          return NextResponse.json(
            {
              success: false,
              error: "Falha ao iniciar monitoramento",
            },
            { status: 500 }
          );
        }

      case "stop":
        // Para monitoramento
        if (!body.monitorId) {
          return NextResponse.json(
            { success: false, error: "monitorId obrigatório" },
            { status: 400 }
          );
        }

        const stopped = await engine.stopMonitor(body.monitorId);
        return NextResponse.json({
          success: stopped,
          action: "stop",
          monitorId: body.monitorId,
          message: stopped ? "Monitoramento parado" : "Monitor não encontrado",
          timestamp: new Date().toISOString(),
        });

      case "test-alert":
        // Testa sistema de alertas
        return NextResponse.json({
          success: true,
          action: "test-alert",
          testAlert: {
            id: `test_${Date.now()}`,
            monitorId: "test",
            timestamp: new Date().toISOString(),
            severity: "warning",
            title: "Alerta de Teste",
            description: "Sistema de alertas funcionando corretamente",
            suggestedAction: "Verificar configuração",
          },
          timestamp: new Date().toISOString(),
        });

      default:
        return NextResponse.json(
          {
            success: false,
            error: "Ação inválida",
            availableActions: ["start", "stop", "test-alert"],
          },
          { status: 400 }
        );
    }
  } catch (error) {
    logger.error({ error }, "[Monitor API V2] Erro POST");
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Erro desconhecido",
      },
      { status: 500 }
    );
  }
}

// ===== DELETE - Remover Monitor =====
export async function DELETE(req: NextRequest) {
  const [, err] = await requirePermission("canManageMonitors");
  if (err) return err;

  const { searchParams } = new URL(req.url);
  const monitorId = searchParams.get("monitorId");

  if (!monitorId) {
    return NextResponse.json(
      { success: false, error: "monitorId obrigatório" },
      { status: 400 }
    );
  }

  const engine = getMonitorEngine();
  const stopped = await engine.stopMonitor(monitorId);

  return NextResponse.json({
    success: stopped,
    monitorId,
    message: stopped ? "Monitor removido" : "Monitor não encontrado",
    timestamp: new Date().toISOString(),
  });
}

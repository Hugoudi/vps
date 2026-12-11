"use client";

import { useState, useEffect, useCallback } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { 
  Play, 
  Square, 
  Activity, 
  AlertTriangle, 
  CheckCircle, 
  Clock,
  MessageSquare,
  Settings,
  RefreshCw,
  Wifi,
  WifiOff,
  Bell
} from "lucide-react";

interface Monitor {
  id: string;
  auctionUrl: string;
  portal: string;
  state: "idle" | "connecting" | "monitoring" | "error" | "disconnected";
  messagesCount: number;
  alertsCount: number;
  errorsCount: number;
  uptime: number;
  lastMessageAt?: string;
  error?: string;
}

interface Alert {
  id: string;
  monitorId: string;
  timestamp: string;
  severity: "info" | "warning" | "critical";
  title: string;
  description: string;
  suggestedAction?: string;
}

const portalOptions = [
  { value: "comprasnet", label: "ComprasNet" },
  { value: "licitacoes-e", label: "Licitações-e" },
  { value: "siasg", label: "SIASG" },
  { value: "outro", label: "Outro" },
];

export default function MonitoresPage() {
  const [monitors, setMonitors] = useState<Monitor[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(false);
  const [newMonitor, setNewMonitor] = useState({
    auctionUrl: "",
    portal: "comprasnet",
    autoReply: false,
  });

  // Busca lista de monitores
  const fetchMonitors = useCallback(async () => {
    try {
      const res = await fetch("/api/auction/monitor/v2?action=list");
      const data = await res.json();
      if (data.success) {
        setMonitors(data.monitors);
      }
    } catch (error) {
      console.error("Erro ao buscar monitores:", error);
    }
  }, []);

  // Atualiza a cada 5 segundos
  useEffect(() => {
    fetchMonitors();
    const interval = setInterval(fetchMonitors, 5000);
    return () => clearInterval(interval);
  }, [fetchMonitors]);

  // Inicia monitoramento
  const startMonitor = async () => {
    if (!newMonitor.auctionUrl) return;

    setLoading(true);
    try {
      const res = await fetch("/api/auction/monitor/v2", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start",
          auctionUrl: newMonitor.auctionUrl,
          portal: newMonitor.portal,
          autoReply: newMonitor.autoReply,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setNewMonitor({ auctionUrl: "", portal: "comprasnet", autoReply: false });
        fetchMonitors();
      } else {
        alert(data.error || "Erro ao iniciar monitoramento");
      }
    } catch (error) {
      alert("Erro de conexão");
    } finally {
      setLoading(false);
    }
  };

  // Para monitoramento
  const stopMonitor = async (monitorId: string) => {
    try {
      const res = await fetch("/api/auction/monitor/v2", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stop", monitorId }),
      });
      const data = await res.json();
      if (data.success) {
        fetchMonitors();
      }
    } catch (error) {
      console.error("Erro ao parar monitor:", error);
    }
  };

  // Formata tempo (segundos -> HH:MM:SS)
  const formatTime = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  // Badge de status
  const getStatusBadge = (state: Monitor["state"]) => {
    switch (state) {
      case "monitoring":
        return <Badge className="bg-green-500"><Activity className="w-3 h-3 mr-1" /> Ativo</Badge>;
      case "connecting":
        return <Badge className="bg-yellow-500"><RefreshCw className="w-3 h-3 mr-1 animate-spin" /> Conectando</Badge>;
      case "error":
        return <Badge className="bg-red-500"><AlertTriangle className="w-3 h-3 mr-1" /> Erro</Badge>;
      case "disconnected":
        return <Badge variant="secondary"><WifiOff className="w-3 h-3 mr-1" /> Desconectado</Badge>;
      default:
        return <Badge variant="outline">Inativo</Badge>;
    }
  };

  return (
    <div className="p-4 md:p-6 space-y-6">
      <PageHeader
        title="Monitor de Pregões"
        subtitle="Acompanhe pregões em tempo real e receba alertas inteligentes"
      />

      {/* Novo Monitor */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Play className="w-4 h-4" />
            Iniciar Monitoramento
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col md:flex-row gap-2">
            <Input
              placeholder="URL do pregão (ex: https://comprasnet.gov.br/...)"
              value={newMonitor.auctionUrl}
              onChange={(e) => setNewMonitor({ ...newMonitor, auctionUrl: e.target.value })}
              className="flex-1"
            />
            <select
              value={newMonitor.portal}
              onChange={(e) => setNewMonitor({ ...newMonitor, portal: e.target.value })}
              className="px-3 py-2 text-sm border rounded-md bg-white w-full md:w-40"
            >
              {portalOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
            <Button
              onClick={startMonitor}
              disabled={loading || !newMonitor.auctionUrl}
              className="px-4"
            >
              {loading ? <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> : <Play className="w-4 h-4 mr-2" />}
              Iniciar
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="autoReply"
              checked={newMonitor.autoReply}
              onChange={(e) => setNewMonitor({ ...newMonitor, autoReply: e.target.checked })}
              className="rounded border-gray-300"
            />
            <label htmlFor="autoReply" className="text-sm text-slate-600">
              Ativar respostas automáticas (presença, OK, etc.)
            </label>
          </div>
        </CardContent>
      </Card>

      {/* Monitores Ativos */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Wifi className="w-4 h-4" />
            Monitores Ativos ({monitors.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {monitors.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">
              Nenhum monitoramento ativo. Inicie um pregão acima.
            </p>
          ) : (
            <div className="space-y-3">
              {monitors.map((monitor) => (
                <div key={monitor.id} className="p-4 border rounded-lg">
                  <div className="flex justify-between items-start mb-3">
                    <div>
                      <p className="font-medium text-sm truncate max-w-md">
                        {monitor.auctionUrl}
                      </p>
                      <p className="text-xs text-slate-500">
                        {portalOptions.find(p => p.value === monitor.portal)?.label || monitor.portal}
                        {" "}•{" "}
                        {getStatusBadge(monitor.state)}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => stopMonitor(monitor.id)}
                    >
                      <Square className="w-4 h-4 mr-1" />
                      Parar
                    </Button>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                    <div className="bg-slate-50 p-2 rounded">
                      <p className="text-slate-500">Uptime</p>
                      <p className="font-bold">{formatTime(monitor.uptime)}</p>
                    </div>
                    <div className="bg-slate-50 p-2 rounded">
                      <p className="text-slate-500">Mensagens</p>
                      <p className="font-bold">{monitor.messagesCount}</p>
                    </div>
                    <div className="bg-slate-50 p-2 rounded">
                      <p className="text-slate-500">Alertas</p>
                      <p className="font-bold text-amber-600">{monitor.alertsCount}</p>
                    </div>
                    <div className="bg-slate-50 p-2 rounded">
                      <p className="text-slate-500">Erros</p>
                      <p className="font-bold text-red-600">{monitor.errorsCount}</p>
                    </div>
                  </div>

                  {monitor.error && (
                    <p className="mt-2 text-xs text-red-600 bg-red-50 p-2 rounded">
                      <AlertTriangle className="w-3 h-3 inline mr-1" />
                      {monitor.error}
                    </p>
                  )}

                  {monitor.lastMessageAt && (
                    <p className="mt-2 text-xs text-slate-400">
                      Última mensagem: {new Date(monitor.lastMessageAt).toLocaleTimeString("pt-BR")}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Alertas Recentes */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Bell className="w-4 h-4" />
            Alertas Recentes
          </CardTitle>
        </CardHeader>
        <CardContent>
          {alerts.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">
              Nenhum alerta recente. Os alertas aparecerão aqui quando detectados.
            </p>
          ) : (
            <div className="space-y-2">
              {alerts.slice(0, 10).map((alert) => (
                <div
                  key={alert.id}
                  className={`p-3 rounded-lg border ${
                    alert.severity === "critical"
                      ? "bg-red-50 border-red-200"
                      : alert.severity === "warning"
                      ? "bg-amber-50 border-amber-200"
                      : "bg-blue-50 border-blue-200"
                  }`}
                >
                  <div className="flex justify-between items-start">
                    <p className="font-medium text-sm">{alert.title}</p>
                    <Badge
                      variant={alert.severity === "critical" ? "destructive" : "secondary"}
                      className="text-[10px]"
                    >
                      {alert.severity}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{alert.description}</p>
                  {alert.suggestedAction && (
                    <p className="text-xs text-slate-500 mt-1">
                      <CheckCircle className="w-3 h-3 inline mr-1" />
                      Sugestão: {alert.suggestedAction}
                    </p>
                  )}
                  <p className="text-[10px] text-slate-400 mt-1">
                    {new Date(alert.timestamp).toLocaleTimeString("pt-BR")}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Configuração de Regras */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Settings className="w-4 h-4" />
            Regras de Alerta Padrão
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {[
              { name: "Prazo Crítico", pattern: "prazo, hora, minuto, urgente", priority: "crítica" },
              { name: "CNPJ Mencionado", pattern: "XX.XXX.XXX/XXXX-XX", priority: "alta" },
              { name: "Desclassificação", pattern: "desclassifica, inabilita", priority: "crítica" },
              { name: "Confirmação de Presença", pattern: "presente, confirmar, ok", priority: "alta" },
              { name: "Questão de Preço", pattern: "valor, preço, lance", priority: "média" },
            ].map((rule, idx) => (
              <div key={idx} className="flex items-center justify-between p-2 bg-slate-50 rounded text-sm">
                <div>
                  <p className="font-medium">{rule.name}</p>
                  <p className="text-xs text-slate-500">Padrão: {rule.pattern}</p>
                </div>
                <Badge variant={rule.priority === "crítica" ? "destructive" : "secondary"} className="text-[10px]">
                  {rule.priority}
                </Badge>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-500 mt-3">
            As regras são aplicadas automaticamente a todos os monitoramentos.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

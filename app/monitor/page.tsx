"use client";

import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PushNotificationsCard } from "@/components/push-notifications-card";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Activity, AlertTriangle, CheckCircle2, Clock, Download, ExternalLink,
  MessageSquare, Pause, Play, Plus, Trash2, WifiOff, Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ─── Tipos ────────────────────────────────────────────────────────────────────

type Platform = "LICITANET" | "BLL" | "COMPRASNET" | "COMPRAS_PUBLICAS" | "BEC_SP" | "LICITAR_DIGITAL" | "OUTRO";
type MonitorStatus = "ONLINE" | "OFFLINE" | "UNKNOWN";

interface MonitorEvent {
  id: string;
  createdAt: string;
  eventType: string;
  messages: Array<{ sender: string; text: string; timestamp: string; lote?: string }>;
  keywords: string[];
}

interface ChatMessage {
  id: string;
  sender: string;
  text: string;
  sentAt: string | null;
  createdAt: string;
}

interface BidMonitor {
  id: string;
  label: string;
  platform: Platform;
  sessionUrl: string;
  alertKeywords: string[];
  isActive: boolean;
  intervalSeconds: number;
  lastPolledAt: string | null;
  lastStatus: MonitorStatus;
  lastMessageAt: string | null;
  createdAt: string;
  events: MonitorEvent[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const PLATFORM_LABELS: Record<Platform, string> = {
  LICITANET:        "Licitanet",
  BLL:              "BLL Compras",
  COMPRASNET:       "ComprasNet",
  COMPRAS_PUBLICAS: "Compras Públicas",
  BEC_SP:           "BEC-SP",
  LICITAR_DIGITAL:  "Licitar Digital",
  OUTRO:            "Outro",
};

function StatusBadge({ status }: { status: MonitorStatus }) {
  if (status === "ONLINE")
    return <Badge className="bg-green-100 text-green-700 border-green-300 gap-1"><CheckCircle2 className="w-3 h-3" />Online</Badge>;
  if (status === "OFFLINE")
    return <Badge className="bg-gray-100 text-gray-600 border-gray-300 gap-1"><WifiOff className="w-3 h-3" />Encerrada</Badge>;
  return <Badge className="bg-yellow-100 text-yellow-700 border-yellow-300 gap-1"><Clock className="w-3 h-3" />Aguardando</Badge>;
}

function EventTypeBadge({ type, keywords }: { type: string; keywords: string[] }) {
  if (type === "KEYWORD_ALERT")
    return <Badge className="bg-orange-100 text-orange-700 border-orange-300 gap-1"><Zap className="w-3 h-3" />Keyword: {keywords.join(", ")}</Badge>;
  if (type === "SESSION_ENDED")
    return <Badge className="bg-gray-100 text-gray-600 gap-1"><WifiOff className="w-3 h-3" />Sessão encerrada</Badge>;
  if (type === "POLL_ERROR")
    return <Badge className="bg-red-100 text-red-700 gap-1"><AlertTriangle className="w-3 h-3" />Erro</Badge>;
  return <Badge className="bg-blue-100 text-blue-700 gap-1"><MessageSquare className="w-3 h-3" />Novas mensagens</Badge>;
}

function timeAgo(date: string | null) {
  if (!date) return "—";
  const diff = Date.now() - new Date(date).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "agora";
  if (m < 60) return `${m}min atrás`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h atrás`;
  return `${Math.floor(h / 24)}d atrás`;
}

// ─── Modal de criação ─────────────────────────────────────────────────────────

const emptyForm = {
  label: "",
  platform: "LICITANET" as Platform,
  sessionUrl: "",
  alertKeywords: "",
  intervalSeconds: "60",
};

function CreateMonitorModal({
  open, onClose,
}: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");
  const [kwTouched, setKwTouched] = useState(false);

  // Keywords do radar PNCP (CNAE do cadastro) — pré-preenche o alerta do monitor
  const { data: pncpKeywords = [] } = useQuery<{ keyword: string; isActive: boolean }[]>({
    queryKey: ["pncp-keywords"],
    queryFn: async () => {
      const res = await fetch("/api/pncp-keywords");
      if (!res.ok) return [];
      return res.json();
    },
    enabled: open,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!open || kwTouched) return;
    const ativas = pncpKeywords.filter((k) => k.isActive).map((k) => k.keyword);
    if (ativas.length > 0) setForm((f) => ({ ...f, alertKeywords: ativas.join(", ") }));
  }, [open, pncpKeywords, kwTouched]);

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/bid-monitors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label:           form.label,
          platform:        form.platform,
          sessionUrl:      form.sessionUrl,
          alertKeywords:   form.alertKeywords.split(",").map((k) => k.trim()).filter(Boolean),
          intervalSeconds: Number(form.intervalSeconds),
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Erro");
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bid-monitors"] });
      onClose();
      setForm(emptyForm);
      setError("");
    },
    onError: (e: Error) => setError(e.message),
  });

  // Auto-detecta plataforma pela URL
  const handleUrlChange = (url: string) => {
    let platform = form.platform;
    if (url.includes("licitanet.com.br"))   platform = "LICITANET";
    else if (url.includes("bllcompras.com")) platform = "BLL";
    else if (url.includes("comprasnet.gov")) platform = "COMPRASNET";
    else if (url.includes("publicadigital")) platform = "COMPRAS_PUBLICAS";
    else if (url.includes("bec.sp.gov"))     platform = "BEC_SP";
    else if (url.includes("licitar.digital")) platform = "LICITAR_DIGITAL";
    setForm((f) => ({ ...f, sessionUrl: url, platform }));
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Novo Monitor de Sessão</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div>
            <Label>URL da sessão pública *</Label>
            <Input
              placeholder="https://licitanet.com.br/sessao/174197"
              value={form.sessionUrl}
              onChange={(e) => handleUrlChange(e.target.value)}
              className="mt-1"
            />
            <p className="text-xs text-muted-foreground mt-1">
              Cole a URL pública da sessão — o portal é detectado automaticamente.
            </p>
          </div>

          <div>
            <Label>Nome do monitor *</Label>
            <Input
              placeholder="PE 025/2026 – Prefeitura de SP"
              value={form.label}
              onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
              className="mt-1"
            />
          </div>

          <div>
            <Label>Portal</Label>
            <Select
              className="mt-1 w-full"
              value={form.platform}
              onChange={(e) => setForm((f) => ({ ...f, platform: e.target.value as Platform }))}
            >
              {Object.entries(PLATFORM_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
          </div>

          <div>
            <Label>Palavras-chave para alerta (separadas por vírgula)</Label>
            <Input
              placeholder="recurso, habilitado, desclassificado, vencedor"
              value={form.alertKeywords}
              onChange={(e) => { setKwTouched(true); setForm((f) => ({ ...f, alertKeywords: e.target.value })); }}
              className="mt-1"
            />
            <p className="text-xs text-muted-foreground mt-1">
              Pré-preenchido com as palavras-chave do seu radar PNCP — edite se quiser.
              Você receberá email imediato quando qualquer uma aparecer no chat.
            </p>
          </div>

          <div>
            <Label>Intervalo de verificação</Label>
            <Select
              className="mt-1 w-full"
              value={form.intervalSeconds}
              onChange={(e) => setForm((f) => ({ ...f, intervalSeconds: e.target.value }))}
            >
              <option value="30">30 segundos (mais frequente)</option>
              <option value="60">60 segundos (recomendado)</option>
              <option value="120">2 minutos</option>
              <option value="300">5 minutos</option>
            </Select>
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending || !form.label || !form.sessionUrl}
          >
            {mutation.isPending ? "Criando..." : "Criar monitor"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Card de monitor ──────────────────────────────────────────────────────────

function MonitorCard({
  monitor,
  onDelete,
  onToggle,
  initialExpanded = false,
}: {
  monitor: BidMonitor;
  onDelete: (id: string) => void;
  onToggle: (id: string, active: boolean) => void;
  initialExpanded?: boolean;
}) {
  const [expandedTab, setExpandedTab] = useState<"chat" | "events" | null>(
    initialExpanded ? "chat" : null,
  );
  // Tolerante ao formato da API: aceita `events` ou `bidMonitorEvent`
  const monitorEvents = (monitor as unknown as { bidMonitorEvent?: MonitorEvent[] }).bidMonitorEvent
    ?? monitor.events
    ?? [];
  const lastEvent = monitorEvents[0];

  // React Query polling a cada 15s para atualizar status em tempo real
  const { data: events } = useQuery({
    queryKey: ["monitor-events", monitor.id],
    queryFn: async () => {
      const res = await fetch(`/api/bid-monitors/${monitor.id}/events?limit=20`);
      return res.json() as Promise<{ events: MonitorEvent[] }>;
    },
    refetchInterval: 15_000,
    enabled: expandedTab === "events",
  });

  // Chat completo (polling a cada 10s — mobile acompanha quase em tempo real)
  const { data: chat } = useQuery({
    queryKey: ["monitor-chat", monitor.id],
    queryFn: async () => {
      const res = await fetch(`/api/bid-monitors/${monitor.id}/messages?limit=150`);
      return res.json() as Promise<{ messages: ChatMessage[] }>;
    },
    refetchInterval: 10_000,
    enabled: expandedTab === "chat",
  });

  return (
    <Card className={`border ${monitor.isActive ? "" : "opacity-60"}`}>
      <CardContent className="p-4">
        {/* Header do card */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-medium text-sm truncate">{monitor.label}</span>
              <Badge variant="outline" className="text-xs shrink-0">
                {PLATFORM_LABELS[monitor.platform]}
              </Badge>
              <StatusBadge status={monitor.lastStatus} />
              {!monitor.isActive && (
                <Badge variant="outline" className="text-xs text-gray-500">Pausado</Badge>
              )}
            </div>

            <div className="flex items-center gap-3 mt-1.5 text-xs text-muted-foreground flex-wrap">
              <span>Verificado: {timeAgo(monitor.lastPolledAt)}</span>
              {monitor.lastMessageAt && (
                <span>Última mensagem: {timeAgo(monitor.lastMessageAt)}</span>
              )}
              {monitor.alertKeywords.length > 0 && (
                <span>🔔 {monitor.alertKeywords.join(", ")}</span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <Button
              variant="ghost" size="icon" className="h-7 w-7"
              title={monitor.isActive ? "Pausar" : "Retomar"}
              onClick={() => onToggle(monitor.id, !monitor.isActive)}
            >
              {monitor.isActive ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </Button>
            <Button
              variant="ghost" size="icon" className="h-7 w-7 text-red-500 hover:text-red-700"
              title="Remover"
              onClick={() => onDelete(monitor.id)}
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          </div>
        </div>

        {/* Último evento */}
        {lastEvent && (
          <div className="mt-2.5 p-2.5 rounded-md bg-muted/50 text-xs">
            <div className="flex items-center gap-2 mb-1">
              <EventTypeBadge type={lastEvent.eventType} keywords={lastEvent.keywords} />
              <span className="text-muted-foreground">{timeAgo(lastEvent.createdAt)}</span>
            </div>
            {lastEvent.messages?.[0] && (
              <p className="text-muted-foreground truncate">
                <strong>{lastEvent.messages[0].sender}:</strong> {lastEvent.messages[0].text}
              </p>
            )}
          </div>
        )}

        {/* Expandir: chat completo ou histórico de eventos */}
        <div className="flex items-center gap-1 mt-2">
          <Button
            variant="ghost" size="sm"
            className={cn("h-7 text-xs px-2", expandedTab === "chat" && "bg-blue-100 text-blue-700")}
            onClick={() => setExpandedTab((t) => (t === "chat" ? null : "chat"))}
          >
            <MessageSquare className="w-3 h-3 mr-1" />
            Chat
          </Button>
          <Button
            variant="ghost" size="sm"
            className={cn("h-7 text-xs px-2", expandedTab === "events" && "bg-blue-100 text-blue-700")}
            onClick={() => setExpandedTab((t) => (t === "events" ? null : "events"))}
          >
            <Zap className="w-3 h-3 mr-1" />
            Eventos
          </Button>
        </div>

        {/* Chat completo do pregão */}
        {expandedTab === "chat" && (
          <div className="mt-2 space-y-1.5 max-h-96 overflow-y-auto rounded-md border bg-muted/30 p-2">
            {(chat?.messages ?? []).map((m) => (
              <div key={m.id} className="text-xs flex gap-2">
                <div className="shrink-0 w-24 text-muted-foreground truncate pt-0.5">
                  {m.sender || "Chat"}
                </div>
                <div className="flex-1">
                  <p className="leading-snug">{m.text}</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    {new Date(m.sentAt ?? m.createdAt).toLocaleString("pt-BR")}
                  </p>
                </div>
              </div>
            ))}
            {!chat?.messages?.length && (
              <p className="text-xs text-muted-foreground text-center py-6">
                Nenhuma mensagem capturada ainda. As mensagens aparecem aqui quando o monitor
                (extensão Chrome ou polling do servidor) detectar atividade no chat.
              </p>
            )}
          </div>
        )}

        {/* Histórico de eventos */}
        {expandedTab === "events" && (
          <div className="mt-2 space-y-2 max-h-80 overflow-y-auto">
            {(events?.events ?? monitorEvents).map((ev) => (
              <div key={ev.id} className="border rounded-md p-2.5 text-xs">
                <div className="flex items-center gap-2 mb-1">
                  <EventTypeBadge type={ev.eventType} keywords={ev.keywords} />
                  <span className="text-muted-foreground">{new Date(ev.createdAt).toLocaleString("pt-BR")}</span>
                </div>
                <div className="space-y-1 mt-1">
                  {ev.messages?.map((m, i) => (
                    <div key={i} className="flex gap-2">
                      <span className="text-muted-foreground shrink-0 w-28 truncate">{m.sender}{m.lote ? ` [${m.lote}]` : ""}</span>
                      <span className="flex-1">{m.text}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {!events?.events?.length && !monitorEvents.length && (
              <p className="text-xs text-muted-foreground text-center py-4">
                Nenhum evento registrado ainda. Os eventos aparecem aqui quando a extensão Chrome detectar palavras-chave no chat do pregão.
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Painel de capacidade (exibido quando nível ≠ ok) ────────────────────────

function CapacityBanner({ total }: { total: number }) {
  const warn     = 500;
  const critical = 1000;
  if (total < warn) return null;

  const isCritical = total >= critical;
  return (
    <div className={`rounded-lg border px-4 py-3 text-sm flex items-center gap-2 ${
      isCritical ? "bg-red-50 border-red-200 text-red-800" : "bg-yellow-50 border-yellow-200 text-yellow-800"
    }`}>
      <AlertTriangle className="w-4 h-4 shrink-0" />
      <span>
        {isCritical ? "🔴" : "🟡"}{" "}
        <strong>{total} monitores ativos</strong> —{" "}
        {isCritical
          ? "capacidade crítica atingida. Contate o suporte ou aumente a infraestrutura."
          : `aproximando do limite (${warn}). Planeje um upgrade de capacidade.`}
      </span>
    </div>
  );
}

// ─── Página principal ─────────────────────────────────────────────────────────

export default function MonitorPage() {
  const qc = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [focusMonitorId, setFocusMonitorId] = useState<string | null>(null);

  // Deep-link do push: /monitor?m=<id> abre o chat do monitor direto.
  // Lê o parâmetro só no client, após a hidratação (evita mismatch de SSR).
  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get("m");
    if (!m) return;
    const t = setTimeout(() => setFocusMonitorId(m), 0);
    return () => clearTimeout(t);
  }, []);

  // React Query com refresh automático a cada 15s
  const { data: monitors = [], isLoading, isError, error } = useQuery<BidMonitor[]>({
    queryKey: ["bid-monitors"],
    queryFn: async () => {
      const res = await fetch("/api/bid-monitors");
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const message = typeof data?.error === "string" ? data.error : "Erro ao carregar";
        throw new Error(message);
      }
      return res.json();
    },
    refetchInterval: 15_000,
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/bid-monitors/${id}`, { method: "DELETE" });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bid-monitors"] }),
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      await fetch(`/api/bid-monitors/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bid-monitors"] }),
  });

  const active   = monitors.filter((m) => m.isActive && m.lastStatus === "ONLINE").length;
  const paused   = monitors.filter((m) => !m.isActive).length;
  const ended    = monitors.filter((m) => m.lastStatus === "OFFLINE").length;
  const withAlert = monitors.filter((m) => m.alertKeywords.length > 0).length;

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <PageHeader
        title="Monitor de Pregões"
        subtitle="Acompanhe em tempo real o chat das sessões de disputa"
        breadcrumbs={[{ label: "Início", href: "/" }, { label: "Monitor de Pregões" }]}
        actions={
          <Button onClick={() => setShowCreate(true)}>
            <Plus className="w-4 h-4 mr-2" />
            Novo monitor
          </Button>
        }
      />

      {/* Card de download da extensão */}
      <Card className="border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50">
        <CardContent className="p-5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="flex items-center gap-4 flex-1">
              <div className="w-12 h-12 rounded-xl bg-white border border-blue-200 shadow-sm flex items-center justify-center shrink-0">
                <img src="/extension/icon128.png" alt="Extensão" className="w-9 h-9 object-contain" />
              </div>
              <div>
                <p className="font-semibold text-sm text-slate-800">Extensão LiciteAgora para Chrome</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Instale a extensão para monitorar o chat do pregão diretamente no portal — sem precisar manter esta aba aberta.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href="/downloads/liciteagora-monitor-chrome.zip"
                download
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-blue-600 text-white hover:bg-blue-700 transition-colors shadow-sm"
              >
                <Download className="w-4 h-4" />
                Baixar extensão
              </a>
              <a
                href="https://github.com/Hugoudi/liciteagora"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-800 hover:bg-white border border-slate-200 transition-colors"
              >
                Como instalar?
              </a>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Card de notificações push (celular) */}
      <PushNotificationsCard />

      {/* Aviso de capacidade */}
      <CapacityBanner total={monitors.filter((m) => m.isActive).length} />

      {/* Estatísticas rápidas */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <Activity className="w-8 h-8 text-green-500 shrink-0" />
            <div>
              <p className="text-2xl font-bold">{active}</p>
              <p className="text-xs text-muted-foreground">Online agora</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <WifiOff className="w-8 h-8 text-gray-400 shrink-0" />
            <div>
              <p className="text-2xl font-bold">{ended}</p>
              <p className="text-xs text-muted-foreground">Sessão encerrada</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <Pause className="w-8 h-8 text-yellow-500 shrink-0" />
            <div>
              <p className="text-2xl font-bold">{paused}</p>
              <p className="text-xs text-muted-foreground">Pausados</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <Zap className="w-8 h-8 text-orange-500 shrink-0" />
            <div>
              <p className="text-2xl font-bold">{withAlert}</p>
              <p className="text-xs text-muted-foreground">Com alertas keyword</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Lista de monitores */}
      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Carregando monitores...</div>
      ) : isError ? (
        <Card>
          <CardContent className="py-12 text-center">
            <AlertTriangle className="w-12 h-12 mx-auto text-red-500 mb-4" />
            <p className="text-red-600 font-medium">Não foi possível carregar os monitores.</p>
            <p className="text-sm text-muted-foreground mt-1">
              {error instanceof Error ? error.message : "Verifique suas permissões de acesso."}
            </p>
          </CardContent>
        </Card>
      ) : monitors.length === 0 ? (
        <Card>
          <CardContent className="py-16 text-center">
            <MessageSquare className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
            <p className="text-muted-foreground">Nenhum monitor configurado.</p>
            <p className="text-sm text-muted-foreground mt-1">
              Clique em <strong>Novo monitor</strong> para começar.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {monitors.map((m) => (
            <MonitorCard
              key={m.id}
              monitor={m}
              initialExpanded={m.id === focusMonitorId}
              onDelete={(id) => { if (confirm("Remover monitor?")) deleteMutation.mutate(id); }}
              onToggle={(id, isActive) => toggleMutation.mutate({ id, isActive })}
            />
          ))}
        </div>
      )}

      <CreateMonitorModal open={showCreate} onClose={() => setShowCreate(false)} />
    </div>
  );
}

"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Activity, AlertTriangle, CheckCircle2, Clock, Zap } from "lucide-react";

// ─── Tipos ────────────────────────────────────────────────────────────────────

interface CapacityConfig {
  id: string;
  warnThreshold:     number;
  criticalThreshold: number;
  maxBatchSize:      number;
  maxConcurrency:    number;
  alertEmails:       string[];
  heartbeatEnabled:  boolean;
  heartbeatUrl:      string | null;
  updatedAt:         string;
}

interface CapacityLog {
  id: string;
  createdAt:       string;
  totalMonitors:   number;
  uniqueUrls:      number;
  newEvents:       number;
  alertsSent:      number;
  errorCount:      number;
  avgResponseMs:   number;
  maxResponseMs:   number;
  batchSize:       number;
  capacityPct:     number;
  alertDispatched: boolean;
}

interface ApiResponse {
  config: CapacityConfig | null;
  logs:   CapacityLog[];
  totalActive: number;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmt(d: string) {
  return new Date(d).toLocaleString("pt-BR");
}

function CapacityBar({ pct }: { pct: number }) {
  const color =
    pct >= 100 ? "bg-red-500"
    : pct >= 80  ? "bg-orange-400"
    : pct >= 50  ? "bg-yellow-400"
    : "bg-emerald-500";
  return (
    <div className="w-full rounded-full h-2 bg-slate-100 overflow-hidden">
      <div
        className={`h-2 rounded-full transition-all ${color}`}
        style={{ width: `${Math.min(pct, 100)}%` }}
      />
    </div>
  );
}

// ─── Sparkline simples (últimos 60 pontos) ─────────────────────────────────────

function Sparkline({ data }: { data: number[] }) {
  if (data.length < 2) return null;
  const max = Math.max(...data, 1);
  const W = 200, H = 40;
  const pts = data.map((v, i) => {
    const x = (i / (data.length - 1)) * W;
    const y = H - (v / max) * H;
    return `${x},${y}`;
  }).join(" ");
  return (
    <svg width={W} height={H} className="overflow-visible">
      <polyline points={pts} fill="none" stroke="var(--app-primary)" strokeWidth="1.5" />
    </svg>
  );
}

// ─── Página ───────────────────────────────────────────────────────────────────

export default function MonitorCapacityPage() {
  const qc = useQueryClient();

  const { data, isLoading } = useQuery<ApiResponse>({
    queryKey: ["monitor-capacity"],
    queryFn: async () => {
      const res = await fetch("/api/admin/monitor-capacity");
      if (!res.ok) throw new Error("Erro ao carregar");
      return res.json();
    },
    refetchInterval: 30_000,
  });

  const config = data?.config;
  const logs   = data?.logs ?? [];
  const totalActive = data?.totalActive ?? 0;

  // ── Form state ──
  const [form, setForm] = useState({
    warnThreshold:     config?.warnThreshold     ?? 500,
    criticalThreshold: config?.criticalThreshold ?? 1000,
    maxBatchSize:      config?.maxBatchSize       ?? 20,
    maxConcurrency:    config?.maxConcurrency     ?? 5,
    alertEmails:       (config?.alertEmails ?? []).join(", "),
    heartbeatEnabled:  config?.heartbeatEnabled  ?? false,
    heartbeatUrl:      config?.heartbeatUrl      ?? "",
  });

  // Sincroniza form quando config carrega
  const [synced, setSynced] = useState(false);
  if (config && !synced) {
    setForm({
      warnThreshold:     config.warnThreshold,
      criticalThreshold: config.criticalThreshold,
      maxBatchSize:      config.maxBatchSize,
      maxConcurrency:    config.maxConcurrency,
      alertEmails:       config.alertEmails.join(", "),
      heartbeatEnabled:  config.heartbeatEnabled,
      heartbeatUrl:      config.heartbeatUrl ?? "",
    });
    setSynced(true);
  }

  const [saveStatus, setSaveStatus] = useState<"idle" | "saved" | "error">("idle");

  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/admin/monitor-capacity", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          warnThreshold:     Number(form.warnThreshold),
          criticalThreshold: Number(form.criticalThreshold),
          maxBatchSize:      Number(form.maxBatchSize),
          maxConcurrency:    Number(form.maxConcurrency),
          alertEmails:       form.alertEmails
            .split(",")
            .map((e) => e.trim())
            .filter(Boolean),
          heartbeatEnabled:  form.heartbeatEnabled,
          heartbeatUrl:      form.heartbeatUrl.trim() || undefined,
        }),
      });
      if (!res.ok) throw new Error("Erro ao salvar");
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["monitor-capacity"] });
      setSynced(false); // força sincronização
      setSaveStatus("saved");
      setTimeout(() => setSaveStatus("idle"), 3000);
    },
    onError: () => {
      setSaveStatus("error");
      setTimeout(() => setSaveStatus("idle"), 3000);
    },
  });

  // Métricas para cards
  const lastLog = logs[0];
  const avgCapacity = logs.length
    ? Math.round(logs.reduce((s, l) => s + l.capacityPct, 0) / logs.length)
    : 0;
  const errorRate = logs.length
    ? Math.round(
        (logs.reduce((s, l) => s + l.errorCount, 0) /
          Math.max(logs.reduce((s, l) => s + l.totalMonitors, 0), 1)) * 100
      )
    : 0;

  const capacityData = [...logs].reverse().map((l) => l.capacityPct);
  const avgRespData  = [...logs].reverse().map((l) => l.avgResponseMs);

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <PageHeader
        title="Monitor de Capacidade"
        subtitle="Saúde do sistema de monitoramento de pregões em tempo real"
        breadcrumbs={[
          { label: "Início", href: "/" },
          { label: "Admin", href: "/admin" },
          { label: "Capacidade do Monitor" },
        ]}
      />

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <Activity className="w-8 h-8 text-blue-500 shrink-0" />
            <div>
              <p className="text-2xl font-bold">{totalActive}</p>
              <p className="text-xs text-[var(--app-text-muted)]">Monitores ativos</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <Zap className="w-8 h-8 text-purple-500 shrink-0" />
            <div>
              <p className="text-2xl font-bold">{lastLog?.uniqueUrls ?? "—"}</p>
              <p className="text-xs text-[var(--app-text-muted)]">URLs únicas/ciclo</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <Clock className="w-8 h-8 text-emerald-500 shrink-0" />
            <div>
              <p className="text-2xl font-bold">{lastLog?.avgResponseMs ?? "—"}<span className="text-sm font-normal">ms</span></p>
              <p className="text-xs text-[var(--app-text-muted)]">Resp. média (último)</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <AlertTriangle className={`w-8 h-8 shrink-0 ${errorRate > 10 ? "text-red-500" : "text-gray-400"}`} />
            <div>
              <p className="text-2xl font-bold">{errorRate}%</p>
              <p className="text-xs text-[var(--app-text-muted)]">Taxa de erro (1h)</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Gráficos de tendência */}
      {logs.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Card>
            <CardContent className="p-4">
              <p className="text-xs font-medium text-[var(--app-text-muted)] mb-2">
                Capacidade % (última hora)
              </p>
              <Sparkline data={capacityData} />
              <div className="mt-2">
                <CapacityBar pct={lastLog?.capacityPct ?? 0} />
                <p className="text-xs text-right text-[var(--app-text-muted)] mt-1">
                  {lastLog?.capacityPct ?? 0}% de capacidade atual
                </p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs font-medium text-[var(--app-text-muted)] mb-2">
                Tempo de resposta médio (ms)
              </p>
              <Sparkline data={avgRespData} />
              <p className="text-xs text-right text-[var(--app-text-muted)] mt-2">
                Média: {Math.round(avgRespData.reduce((a, b) => a + b, 0) / (avgRespData.length || 1))}ms
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Configuração */}
      <Card>
        <CardContent className="p-5 space-y-4">
          <h2 className="font-semibold text-sm">⚙️ Configuração de thresholds</h2>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Alerta WARN (monitores ativos)</Label>
              <Input
                type="number"
                className="mt-1"
                value={form.warnThreshold}
                onChange={(e) => setForm((f) => ({ ...f, warnThreshold: Number(e.target.value) }))}
              />
              <p className="text-xs text-[var(--app-text-muted)] mt-1">
                Email de aviso ao atingir este número.
              </p>
            </div>
            <div>
              <Label>Alerta CRÍTICO (monitores ativos)</Label>
              <Input
                type="number"
                className="mt-1"
                value={form.criticalThreshold}
                onChange={(e) => setForm((f) => ({ ...f, criticalThreshold: Number(e.target.value) }))}
              />
              <p className="text-xs text-[var(--app-text-muted)] mt-1">
                Email urgente — considere escalar infra.
              </p>
            </div>
            <div>
              <Label>Tamanho do lote (URLs/ciclo)</Label>
              <Input
                type="number"
                className="mt-1"
                value={form.maxBatchSize}
                onChange={(e) => setForm((f) => ({ ...f, maxBatchSize: Number(e.target.value) }))}
              />
              <p className="text-xs text-[var(--app-text-muted)] mt-1">
                Máx. 100. Aumentar degrada serverless.
              </p>
            </div>
            <div>
              <Label>Concorrência máxima (fetches/lote)</Label>
              <Input
                type="number"
                className="mt-1"
                value={form.maxConcurrency}
                onChange={(e) => setForm((f) => ({ ...f, maxConcurrency: Number(e.target.value) }))}
              />
              <p className="text-xs text-[var(--app-text-muted)] mt-1">
                Recomendado: 5. Máx: 20.
              </p>
            </div>
          </div>

          <div>
            <Label>E-mails para alerta de capacidade (separados por vírgula)</Label>
            <Input
              className="mt-1"
              placeholder="admin@empresa.com, cto@empresa.com"
              value={form.alertEmails}
              onChange={(e) => setForm((f) => ({ ...f, alertEmails: e.target.value }))}
            />
          </div>

          {/* ── Heartbeat Watchdog ─────────────────────────────────────────── */}
          <div className="border rounded-lg p-4 space-y-3 bg-slate-50">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium">🔔 Heartbeat Watchdog</p>
                <p className="text-xs text-[var(--app-text-muted)] mt-0.5">
                  Após cada rodada bem-sucedida, o cron pinga uma URL externa (ex: Cronitor, Better Uptime).
                  Se o ping parar, o serviço externo te alerta — protege contra falhas silenciosas do cron.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={form.heartbeatEnabled}
                onClick={() => setForm((f) => ({ ...f, heartbeatEnabled: !f.heartbeatEnabled }))}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none ${
                  form.heartbeatEnabled ? "bg-emerald-500" : "bg-slate-300"
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                    form.heartbeatEnabled ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
            {form.heartbeatEnabled && (
              <div>
                <Label>URL de ping (GET)</Label>
                <Input
                  className="mt-1 font-mono text-xs"
                  placeholder="https://cronitor.io/p/SEU_TOKEN/bid-monitor"
                  value={form.heartbeatUrl}
                  onChange={(e) => setForm((f) => ({ ...f, heartbeatUrl: e.target.value }))}
                />
                <p className="text-xs text-[var(--app-text-muted)] mt-1">
                  Compatível com Cronitor (gratuito), Better Uptime, Healthchecks.io, UptimeRobot etc.
                  Configure o monitor externo com timeout de 90 segundos.
                </p>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 pt-2">
            <Button
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
            >
              {saveMutation.isPending ? "Salvando..." : "Salvar configuração"}
            </Button>
            {saveStatus === "saved" && (
              <span className="text-sm text-green-600 flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4" /> Salvo
              </span>
            )}
            {saveStatus === "error" && (
              <span className="text-sm text-red-600">Erro ao salvar</span>
            )}
            {config?.updatedAt && (
              <span className="text-xs text-[var(--app-text-muted)] ml-auto">
                Última atualização: {fmt(config.updatedAt)}
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Tabela dos últimos ciclos */}
      <Card>
        <CardContent className="p-4">
          <h2 className="font-semibold text-sm mb-3">📋 Últimos 60 ciclos de polling</h2>
          {isLoading ? (
            <p className="text-xs text-[var(--app-text-muted)] py-4 text-center">
              Carregando...
            </p>
          ) : logs.length === 0 ? (
            <p className="text-xs text-[var(--app-text-muted)] py-4 text-center">
              Nenhum ciclo registrado. O cron ainda não foi executado.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[var(--app-text-muted)] border-b">
                    <th className="pb-2 pr-3">Horário</th>
                    <th className="pb-2 pr-3">Monitores</th>
                    <th className="pb-2 pr-3">URLs únicas</th>
                    <th className="pb-2 pr-3">Novos eventos</th>
                    <th className="pb-2 pr-3">Resp. média</th>
                    <th className="pb-2 pr-3">Erros</th>
                    <th className="pb-2 pr-3">Capacidade</th>
                    <th className="pb-2">Alerta</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {logs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50">
                      <td className="py-1.5 pr-3 tabular-nums">{fmt(log.createdAt)}</td>
                      <td className="py-1.5 pr-3 font-mono">{log.totalMonitors}</td>
                      <td className="py-1.5 pr-3 font-mono">{log.uniqueUrls}</td>
                      <td className="py-1.5 pr-3 font-mono">{log.newEvents}</td>
                      <td className="py-1.5 pr-3 font-mono">{log.avgResponseMs}ms</td>
                      <td className="py-1.5 pr-3">
                        {log.errorCount > 0 ? (
                          <span className="text-red-600 font-medium">{log.errorCount}</span>
                        ) : (
                          <span className="text-green-600">0</span>
                        )}
                      </td>
                      <td className="py-1.5 pr-3">
                        <div className="flex items-center gap-2">
                          <CapacityBar pct={log.capacityPct} />
                          <span className="font-mono w-10 text-right">{log.capacityPct}%</span>
                        </div>
                      </td>
                      <td className="py-1.5">
                        {log.alertDispatched ? (
                          <Badge className="bg-orange-100 text-orange-700 text-[10px]">
                            Enviado
                          </Badge>
                        ) : (
                          <span className="text-[var(--app-text-muted)]">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

"use client";

import { useState, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  Activity,
  Zap,
  Clock,
  Globe,
  Server,
  Bell,
  Building2,
  Info,
} from "lucide-react";

type CheckStatus = "ok" | "warn" | "error" | "info";

interface Check {
  name: string;
  key: string;
  status: CheckStatus;
  latencyMs?: number;
  details: Record<string, any>;
  message: string;
}

interface HealthResponse {
  overall: "healthy" | "degraded" | "critical";
  timestamp: string;
  checks: Check[];
  env: {
    hasToken: boolean;
    tokenType: string;
    hasWebhookSecret: boolean;
    hasAppUrl: boolean;
    appUrl: string;
  };
}

const STATUS_CONFIG: Record<CheckStatus, { color: string; bg: string; icon: typeof CheckCircle2; label: string }> = {
  ok: { color: "text-emerald-600", bg: "bg-emerald-50 border-emerald-200", icon: CheckCircle2, label: "OK" },
  warn: { color: "text-amber-600", bg: "bg-amber-50 border-amber-200", icon: AlertTriangle, label: "Atenção" },
  error: { color: "text-red-600", bg: "bg-red-50 border-red-200", icon: XCircle, label: "Erro" },
  info: { color: "text-blue-600", bg: "bg-blue-50 border-blue-200", icon: Info, label: "Info" },
};

const OVERALL_CONFIG: Record<string, { color: string; bg: string; label: string; icon: typeof CheckCircle2 }> = {
  healthy: { color: "text-emerald-600", bg: "bg-emerald-100", label: "Tudo funcionando", icon: CheckCircle2 },
  degraded: { color: "text-amber-600", bg: "bg-amber-100", label: "Funcionando com ressalvas", icon: AlertTriangle },
  critical: { color: "text-red-600", bg: "bg-red-100", label: "Comunicação interrompida", icon: XCircle },
};

const CHECK_ICONS: Record<string, typeof Activity> = {
  env: Globe,
  token: Server,
  methods: Activity,
  preference: Zap,
  subscription: Zap,
  webhooks: Bell,
  orgs: Building2,
};

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return `${sec}s atrás`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}min atrás`;
  const hr = Math.floor(min / 60);
  return `${hr}h atrás`;
}

export default function MpHealthPage() {
  const router = useRouter();
  const [data, setData] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFetch, setLastFetch] = useState<Date | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/admin/mp-health");
      if (res.status === 403 || res.status === 401) {
        setForbidden(true);
        return;
      }
      if (!res.ok) {
        setError(`Erro ${res.status}`);
        return;
      }
      const json = await res.json();
      setData(json);
      setLastFetch(new Date());
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(load, 30000);
    return () => clearInterval(interval);
  }, [autoRefresh, load]);

  if (forbidden) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <p className="text-2xl font-bold text-slate-700">Acesso negado</p>
        <p className="text-slate-500">Você precisa ser superadmin para acessar esta página.</p>
        <Button variant="outline" onClick={() => router.push("/")}>Voltar ao início</Button>
      </div>
    );
  }

  const overall = data?.overall ?? "healthy";
  const overallCfg = OVERALL_CONFIG[overall];
  const OverallIcon = overallCfg.icon;

  return (
    <div className="max-w-5xl mx-auto py-6 px-4 space-y-6">
      <PageHeader
        title="Monitor Mercado Pago"
        subtitle="Saúde da comunicação com a API do Mercado Pago"
        breadcrumbs={[
          { label: "Início", href: "/" },
          { label: "Admin", href: "/admin" },
          { label: "Monitor MP" },
        ]}
        actions={
          <div className="flex gap-2 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAutoRefresh((v) => !v)}
            >
              <RefreshCw className={cn("w-3.5 h-3.5 mr-1", autoRefresh && "animate-spin")} />
              {autoRefresh ? "Auto (30s)" : "Auto refresh"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => { setLoading(true); load(); }}
            >
              <RefreshCw className={cn("w-3.5 h-3.5 mr-1", loading && "animate-spin")} />
              Atualizar
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/admin/webhook-logs")}>
              <Bell className="w-3.5 h-3.5 mr-1" />
              Logs de Webhook
            </Button>
          </div>
        }
      />

      {/* Status geral */}
      <Card className={cn("border-2", overallCfg.bg)}>
        <CardContent className="p-6 flex items-center gap-4">
          <div className={cn("w-14 h-14 rounded-full flex items-center justify-center", overallCfg.bg)}>
            <OverallIcon className={cn("w-8 h-8", overallCfg.color)} />
          </div>
          <div className="flex-1">
            <p className={cn("text-xl font-bold", overallCfg.color)}>
              {overallCfg.label}
            </p>
            <p className="text-sm text-slate-500">
              {data?.checks.filter((c) => c.status === "ok").length ?? 0} OK · {" "}
              {data?.checks.filter((c) => c.status === "warn").length ?? 0} atenção · {" "}
              {data?.checks.filter((c) => c.status === "error").length ?? 0} erro
            </p>
          </div>
          {lastFetch && (
            <div className="text-right">
              <p className="text-xs text-slate-400 flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {timeAgo(lastFetch.toISOString())}
              </p>
              <p className="text-xs text-slate-400">
                {data?.env.tokenType === "sandbox" ? "🔧 Sandbox" : data?.env.tokenType === "production" ? "🚀 Produção" : "❓ Unknown"}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {error && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="p-4 text-red-700 text-sm">
            Erro ao carregar: {error}
          </CardContent>
        </Card>
      )}

      {/* Checks individuais */}
      {loading && !data ? (
        <Card>
          <CardContent className="py-16 text-center text-sm text-slate-400">
            <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2" />
            Testando comunicação com Mercado Pago...
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {data?.checks.map((check) => {
            const cfg = STATUS_CONFIG[check.status];
            const Icon = cfg.icon;
            const CheckIcon = CHECK_ICONS[check.key] ?? Activity;
            return (
              <Card key={check.key} className={cn("border", cfg.bg)}>
                <CardContent className="p-4">
                  <div className="flex items-start gap-3">
                    <div className={cn("w-9 h-9 rounded-lg flex items-center justify-center shrink-0", cfg.bg)}>
                      <CheckIcon className={cn("w-5 h-5", cfg.color)} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-semibold text-sm text-slate-800">{check.name}</p>
                        <Badge className={cn("text-[10px] border", cfg.bg, cfg.color)}>
                          <Icon className="w-3 h-3 mr-0.5" />
                          {cfg.label}
                        </Badge>
                        {check.latencyMs !== undefined && (
                          <span className="text-xs text-slate-400 flex items-center gap-0.5">
                            <Clock className="w-3 h-3" />
                            {check.latencyMs}ms
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-slate-600 mt-1">{check.message}</p>

                      {/* Detalhes específicos por tipo de check */}
                      {check.key === "env" && (
                        <div className="mt-2 flex flex-wrap gap-2 text-xs">
                          <span className={cn("px-2 py-0.5 rounded", check.details.hasToken ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700")}>
                            Token: {check.details.tokenType as string}
                          </span>
                          <span className={cn("px-2 py-0.5 rounded", check.details.hasWebhookSecret ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700")}>
                            Webhook Secret: {check.details.hasWebhookSecret ? "✓" : "✗"}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono">
                            URL: {check.details.appUrl as string}
                          </span>
                        </div>
                      )}

                      {check.key === "methods" && (
                        <div className="mt-2 flex flex-wrap gap-2 text-xs">
                          {check.details.pix && <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700">PIX ✅</span>}
                          {!check.details.pix && <span className="px-2 py-0.5 rounded bg-red-100 text-red-700">PIX ❌</span>}
                          {check.details.boleto && <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700">Boleto ✅</span>}
                          {!check.details.boleto && <span className="px-2 py-0.5 rounded bg-red-100 text-red-700">Boleto ❌</span>}
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                            Total: {check.details.total} métodos
                          </span>
                        </div>
                      )}

                      {check.key === "webhooks" && check.details.recent && (
                        <div className="mt-2">
                          <div className="flex gap-3 text-xs mb-2">
                            <span className="text-slate-600">24h: <strong>{check.details.total24h}</strong></span>
                            {check.details.errors24h > 0 && (
                              <span className="text-red-600">Erros: <strong>{check.details.errors24h}</strong></span>
                            )}
                          </div>
                          {(check.details.recent as any[]).length > 0 && (
                            <div className="space-y-1">
                              {(check.details.recent as any[]).map((log) => (
                                <div key={log.id} className="flex items-center gap-2 text-xs bg-white/60 rounded px-2 py-1">
                                  <span className={cn(
                                    "px-1.5 py-0.5 rounded font-mono text-[10px]",
                                    log.status === "processed" && "bg-emerald-100 text-emerald-700",
                                    log.status === "error" && "bg-red-100 text-red-700",
                                    log.status === "ignored" && "bg-slate-100 text-slate-500",
                                  )}>
                                    {log.status}
                                  </span>
                                  <span className="font-mono text-slate-600">{log.eventType}</span>
                                  <span className="text-slate-400 ml-auto">
                                    {new Date(log.receivedAt).toLocaleString("pt-BR")}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {check.key === "orgs" && (
                        <div className="mt-2 flex gap-3 text-xs">
                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-700">
                            Suspensas: {check.details.suspended}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-red-100 text-red-700">
                            Canceladas: {check.details.cancelled}
                          </span>
                          {check.details.expiredTrials > 0 && (
                            <span className="px-2 py-0.5 rounded bg-orange-100 text-orange-700">
                              Trials expirados: {check.details.expiredTrials}
                            </span>
                          )}
                        </div>
                      )}

                      {check.status === "error" && check.details.error && (
                        <details className="mt-2">
                          <summary className="text-xs text-red-600 cursor-pointer">Ver erro detalhado</summary>
                          <pre className="text-xs bg-red-50 rounded p-2 mt-1 overflow-x-auto">
                            {JSON.stringify(check.details.error, null, 2)}
                          </pre>
                        </details>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Guia de diagnóstico */}
      <Card>
        <CardContent className="p-5">
          <h2 className="font-semibold text-sm mb-3">🔧 Guia de Diagnóstico</h2>
          <div className="space-y-2 text-xs text-slate-600">
            <p><strong className="text-red-600">Token inválido:</strong> Verifique <code className="bg-slate-100 px-1 rounded">MP_ACCESS_TOKEN</code> no .env. Token sandbox começa com <code>TEST-</code>, produção com <code>APP_USR-</code>.</p>
            <p><strong className="text-amber-600">Webhook Secret ausente:</strong> Configure webhooks no <a href="https://www.mercadopago.com.br/developers/panel" target="_blank" rel="noopener" className="text-blue-600 underline">painel do MP</a> → Sua aplicação → Notificações → Webhooks. Copie o secret para <code className="bg-slate-100 px-1 rounded">MP_WEBHOOK_SECRET</code>.</p>
            <p><strong className="text-amber-600">Preferência/Assinatura falhou:</strong> O MP rejeita <code>http://</code> em notification_url e back_urls. Use HTTPS em produção.</p>
            <p><strong className="text-blue-600">Nenhum webhook recebido:</strong> Configure a URL do webhook no painel do MP apontando para <code className="bg-slate-100 px-1 rounded">{data?.env.appUrl ?? "https://seu-dominio"}/api/billing/webhook-mp</code></p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

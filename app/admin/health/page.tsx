"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";
import type { PncpHealthEntry } from "@/app/api/cron/pncp-health/route";

type Status = "ok" | "warn" | "error";

type CheckResult = {
  name: string;
  status: Status;
  latencyMs?: number;
  detail: string;
  extra?: Record<string, unknown>;
};

type HealthData = {
  overall: Status;
  checkedAt: string;
  checks: CheckResult[];
};

const STATUS_CONFIG: Record<Status, { label: string; dot: string; card: string; badge: string }> = {
  ok:    { label: "OK",      dot: "bg-green-500",  card: "border-green-200 bg-green-50",  badge: "bg-green-100 text-green-800 border-green-200" },
  warn:  { label: "Alerta",  dot: "bg-amber-400",  card: "border-amber-200 bg-amber-50",  badge: "bg-amber-100 text-amber-800 border-amber-200" },
  error: { label: "Erro",    dot: "bg-red-500",    card: "border-red-200 bg-red-50",      badge: "bg-red-100 text-red-800 border-red-200" },
};

const OVERALL_CONFIG: Record<Status, { bg: string; text: string; label: string; icon: string }> = {
  ok:    { bg: "bg-green-50 border-green-200",  text: "text-green-800",  label: "Todos os serviços operacionais", icon: "✅" },
  warn:  { bg: "bg-amber-50 border-amber-200",  text: "text-amber-800",  label: "Alguns serviços com alertas",    icon: "⚠️" },
  error: { bg: "bg-red-50 border-red-200",      text: "text-red-800",    label: "Um ou mais serviços com falha",  icon: "🔴" },
};

function LatencyBadge({ ms }: { ms?: number }) {
  if (ms === undefined) return null;
  const color = ms < 300 ? "text-green-700" : ms < 1000 ? "text-amber-700" : "text-red-700";
  return (
    <span className={cn("text-xs font-mono font-medium ml-2", color)}>
      {ms}ms
    </span>
  );
}

function ExtraDetail({ extra }: { extra: Record<string, unknown> }) {
  return (
    <div className="mt-2 rounded bg-white border border-slate-200 divide-y divide-slate-100 text-xs font-mono">
      {Object.entries(extra).map(([k, v]) => {
        if (Array.isArray(v)) {
          return (
            <div key={k} className="px-3 py-1.5">
              <span className="text-slate-500 font-sans">{k}:</span>
              {v.length === 0 ? (
                <span className="ml-1 text-slate-400">—</span>
              ) : (
                <ul className="mt-0.5 space-y-0.5 pl-2">
                  {(v as any[]).map((item, i) => (
                    <li key={i} className="text-slate-700">
                      {typeof item === "object" ? JSON.stringify(item) : String(item)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        }
        return (
          <div key={k} className="px-3 py-1.5 flex gap-2">
            <span className="text-slate-400 font-sans">{k}:</span>
            <span className="text-slate-700 break-all">{String(v)}</span>
          </div>
        );
      })}
    </div>
  );
}

function CheckCard({ check }: { check: CheckResult }) {
  const [expanded, setExpanded] = useState(check.status !== "ok");
  const cfg = STATUS_CONFIG[check.status];

  return (
    <Card className={cn("border transition-all", cfg.card)}>
      <CardContent className="pt-4 pb-3">
        <div
          className="flex items-start gap-3 cursor-pointer select-none"
          onClick={() => setExpanded((e) => !e)}
        >
          {/* Status dot (pulsing if error) */}
          <div className="mt-0.5 relative shrink-0">
            <div className={cn("w-3 h-3 rounded-full", cfg.dot)} />
            {check.status === "error" && (
              <div className={cn("absolute inset-0 w-3 h-3 rounded-full animate-ping opacity-60", cfg.dot)} />
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold text-slate-800">{check.name}</span>
              <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded-full border", cfg.badge)}>
                {cfg.label}
              </span>
              <LatencyBadge ms={check.latencyMs} />
              <span className="ml-auto text-xs text-slate-400">{expanded ? "▲" : "▼"}</span>
            </div>
            <p className="text-sm text-slate-600 mt-0.5">{check.detail}</p>
          </div>
        </div>

        {expanded && check.extra && (
          <div className="mt-3 ml-6">
            <ExtraDetail extra={check.extra} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

type PncpStatusData = {
  history: PncpHealthEntry[];
  lastCheck: PncpHealthEntry | null;
  uptime24h: number | null;
  avgLatency: number | null;
  counts: { ok: number; warn: number; error: number; total: number } | null;
};

function PncpHistoryCard() {
  const [data, setData] = useState<PncpStatusData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/pncp-status");
      if (!res.ok) { setError("Sem dados"); return; }
      setData(await res.json());
    } catch {
      setError("Falha ao carregar");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const last = data?.lastCheck;
  const lastStatus = last?.status ?? "ok";
  const cfg = STATUS_CONFIG[lastStatus];

  // Sparkline: últimas 60 entradas (5h a cada 5min), da mais antiga para mais recente
  const sparkEntries = (data?.history ?? []).slice(0, 60).reverse();

  function formatTs(ts: string) {
    return new Date(ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }

  return (
    <Card className="border border-slate-200">
      <CardHeader className="pb-2 pt-4 px-4">
        <CardTitle className="text-sm font-semibold text-slate-700 flex items-center gap-2">
          <span>PNCP — Histórico de disponibilidade (24h)</span>
          {last && (
            <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded-full border", cfg.badge)}>
              {cfg.label}
            </span>
          )}
          <Button size="sm" variant="ghost" className="ml-auto h-6 px-2 text-xs" onClick={load} disabled={loading}>
            ↻
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 pb-4 space-y-3">
        {loading && <div className="h-10 bg-slate-100 animate-pulse rounded" />}
        {error && <p className="text-xs text-slate-400">{error} — configure o cron /api/cron/pncp-health</p>}
        {!loading && !error && data && data.history.length === 0 && (
          <p className="text-xs text-slate-400">Nenhum dado ainda. Configure o cron <code className="bg-slate-100 px-1 rounded">POST /api/cron/pncp-health</code> para rodar a cada 5 minutos.</p>
        )}

        {!loading && sparkEntries.length > 0 && (
          <>
            {/* Métricas rápidas */}
            <div className="flex gap-4 text-xs">
              <div>
                <span className="text-slate-400">Uptime 24h</span>
                <p className={cn("text-lg font-bold", (data?.uptime24h ?? 100) >= 95 ? "text-green-600" : (data?.uptime24h ?? 100) >= 80 ? "text-amber-600" : "text-red-600")}>
                  {data?.uptime24h ?? "—"}%
                </p>
              </div>
              <div>
                <span className="text-slate-400">Latência média</span>
                <p className="text-lg font-bold text-slate-700">{data?.avgLatency ?? "—"}ms</p>
              </div>
              <div>
                <span className="text-slate-400">Incidentes</span>
                <p className="text-lg font-bold text-red-600">{data?.counts?.error ?? 0}</p>
              </div>
              <div>
                <span className="text-slate-400">Alertas</span>
                <p className="text-lg font-bold text-amber-600">{data?.counts?.warn ?? 0}</p>
              </div>
              {last && (
                <div className="ml-auto text-right">
                  <span className="text-slate-400">Última verificação</span>
                  <p className="text-xs font-medium text-slate-600">{formatTs(last.ts)}</p>
                  <p className="text-xs text-slate-400">{last.detail}</p>
                </div>
              )}
            </div>

            {/* Sparkline */}
            <div className="flex items-end gap-px h-10" title="Verde=OK · Amarelo=Lento · Vermelho=Erro">
              {sparkEntries.map((e, i) => {
                const color =
                  e.status === "ok" ? "bg-green-500" :
                  e.status === "warn" ? "bg-amber-400" : "bg-red-500";
                const height = e.status === "error" ? 100 : Math.min(100, Math.max(20, 100 - (e.latencyMs / 100)));
                return (
                  <div
                    key={i}
                    className={cn("rounded-sm flex-1 min-w-0 transition-all", color)}
                    style={{ height: `${height}%` }}
                    title={`${formatTs(e.ts)} — ${e.detail}`}
                  />
                );
              })}
            </div>
            <div className="flex justify-between text-[10px] text-slate-400">
              <span>{sparkEntries[0] ? formatTs(sparkEntries[0].ts) : ""}</span>
              <span>← últimas verificações</span>
              <span>{sparkEntries[sparkEntries.length - 1] ? formatTs(sparkEntries[sparkEntries.length - 1].ts) : ""}</span>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export default function HealthPage() {
  const router = useRouter();
  const [data, setData] = useState<HealthData | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);

  const run = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/health");
      if (res.status === 403 || res.status === 401) { setForbidden(true); return; }
      const json = await res.json();
      setData(json);
      setLastRefresh(new Date());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { run(); }, [run]);

  if (forbidden) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <p className="text-2xl font-bold text-slate-700">Acesso negado</p>
        <p className="text-slate-500">Apenas superadmins podem acessar o diagnóstico.</p>
        <Button variant="outline" onClick={() => router.push("/")}>Voltar ao início</Button>
      </div>
    );
  }

  const overall = data?.overall ?? "ok";
  const overallCfg = OVERALL_CONFIG[overall];
  const okCount = data?.checks.filter((c) => c.status === "ok").length ?? 0;
  const total = data?.checks.length ?? 0;

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="Diagnóstico de serviços"
        subtitle="Status em tempo real de todas as integrações da plataforma."
        breadcrumbs={[
          { label: "Início", href: "/" },
          { label: "Admin", href: "/admin" },
          { label: "Diagnóstico" },
        ]}
        actions={
          <Button
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={run}
          >
            {loading ? "Verificando…" : "↻ Verificar agora"}
          </Button>
        }
      />

      {/* Banner overall */}
      {data && (
        <div className={cn("rounded-lg border px-4 py-3 flex items-center gap-3", overallCfg.bg)}>
          <span className="text-xl">{overallCfg.icon}</span>
          <div>
            <p className={cn("font-semibold text-sm", overallCfg.text)}>{overallCfg.label}</p>
            <p className="text-xs text-slate-500">
              {okCount}/{total} serviços OK &bull; Verificado em{" "}
              {lastRefresh?.toLocaleTimeString("pt-BR")}
            </p>
          </div>
        </div>
      )}

      {/* Loading skeleton */}
      {loading && !data && (
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-16 rounded-lg bg-slate-100 animate-pulse" />
          ))}
        </div>
      )}

      {/* PNCP History */}
      <PncpHistoryCard />

      {/* Check cards */}
      {data && (
        <div className="space-y-3">
          {data.checks.map((check) => (
            <CheckCard key={check.name} check={check} />
          ))}
        </div>
      )}

      {/* Legend */}
      <div className="flex gap-4 text-xs text-slate-400 pt-1">
        {(["ok", "warn", "error"] as Status[]).map((s) => (
          <span key={s} className="flex items-center gap-1.5">
            <span className={cn("w-2 h-2 rounded-full inline-block", STATUS_CONFIG[s].dot)} />
            {STATUS_CONFIG[s].label}
          </span>
        ))}
        <span className="ml-auto">Latência: <span className="text-green-700">&lt;300ms</span> · <span className="text-amber-700">&lt;1s</span> · <span className="text-red-700">&gt;1s</span></span>
      </div>
    </div>
  );
}

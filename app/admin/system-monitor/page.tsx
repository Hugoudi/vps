"use client";

import { useState, useEffect, useCallback } from "react";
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
  Clock,
  Users,
  Database,
  Globe,
  Bell,
  Server,
  Zap,
} from "lucide-react";

interface CronStatus {
  key: string;
  label: string;
  schedule: string;
  lastActivity: string | null;
  ageHours: number | null;
  status: "ok" | "stale" | "unknown";
}

interface SystemData {
  overall: "healthy" | "degraded" | "critical";
  timestamp: string;
  crons: CronStatus[];
  userAccess: {
    recentLogins: any[];
    loginCount24h: number;
    inactiveUsers: number;
    activeSessions: number;
    expiredSessions: number;
    usersNeverLoggedIn: number;
    totalUsers: number;
  };
  pncpSync: {
    homologados: number;
    atasPublicadas: number;
    totalAtas: number;
    totalCommitments: number;
    recentHomologacoes: number;
    recentAtas: number;
    recentEmpenhos: number;
    orgsSemCnpj: number;
    lastSync: string | null;
  };
  portais: {
    ativos: number;
    comErro: number;
    total: number;
    alertas24h: number;
    details: any[];
  };
  alerts: {
    certidoesVencendo: number;
    certidoesVencidas: number;
    certidaoAlerts7d: number;
    atasVencendo: number;
    atasVencidas: number;
    atasStatusVencida: number;
  };
  trials: {
    active: number;
    expiringSoon: number;
    expired: number;
  };
  database: {
    totalOrgs: number;
    activeOrgs: number;
    suspendedOrgs: number;
    cancelledOrgs: number;
    totalBids: number;
    totalProposals: number;
    totalUsers: number;
    activeBidMonitors: number;
    offlineBidMonitors: number;
  };
  webhooks: {
    total24h: number;
    errors24h: number;
  };
  capacity: any;
  env: Record<string, any>;
  staleCrons: number;
  unknownCrons: number;
}

export default function SystemMonitorPage() {
  const router = useRouter();
  const [data, setData] = useState<SystemData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/system-monitor");
      if (res.status === 403) {
        setError("Acesso negado. Apenas superadmin.");
        return;
      }
      if (!res.ok) throw new Error("Erro ao buscar dados");
      const json = await res.json();
      setData(json);
      setLastUpdate(new Date());
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    if (!autoRefresh) return;
    const interval = setInterval(fetchData, 15000);
    return () => clearInterval(interval);
  }, [fetchData, autoRefresh]);

  const overallConfig = {
    healthy: { icon: CheckCircle2, color: "text-green-600", bg: "bg-green-50 border-green-200", label: "Sistema Saudável" },
    degraded: { icon: AlertTriangle, color: "text-amber-600", bg: "bg-amber-50 border-amber-200", label: "Sistema Degradado" },
    critical: { icon: XCircle, color: "text-red-600", bg: "bg-red-50 border-red-200", label: "Sistema Crítico" },
  };

  const cronStatusConfig = {
    ok: { icon: CheckCircle2, color: "text-green-600", bg: "bg-green-50", label: "OK" },
    stale: { icon: AlertTriangle, color: "text-amber-600", bg: "bg-amber-50", label: "ATRASADO" },
    unknown: { icon: XCircle, color: "text-slate-400", bg: "bg-slate-50", label: "NUNCA RODOU" },
  };

  function formatAge(hours: number | null): string {
    if (hours === null) return "—";
    if (hours < 1) return `${Math.round(hours * 60)}min atrás`;
    if (hours < 24) return `${Math.round(hours * 10) / 10}h atrás`;
    return `${Math.round(hours / 24 * 10) / 10}d atrás`;
  }

  function formatDateTime(iso: string | null): string {
    if (!iso) return "—";
    return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  }

  if (loading) {
    return (
      <div className="p-8">
        <PageHeader title="Monitor do Sistema" subtitle="Carregando..." />
        <div className="flex items-center gap-2 text-slate-400 mt-8">
          <RefreshCw className="h-4 w-4 animate-spin" />
          Coletando métricas...
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8">
        <PageHeader title="Monitor do Sistema" subtitle="Erro" />
        <Card className="p-6 mt-4 border-red-200 bg-red-50">
          <p className="text-red-700">{error}</p>
        </Card>
      </div>
    );
  }

  if (!data) return null;

  const overall = overallConfig[data.overall];
  const OverallIcon = overall.icon;

  return (
    <div className="space-y-6">
      <PageHeader
        title="🖥️ Monitor do Sistema"
        subtitle="Dashboard unificado de todos os processos automatizados, acessos e integrações"
        actions={
          <div className="flex items-center gap-3">
            <Button
              variant={autoRefresh ? "default" : "outline"}
              size="sm"
              onClick={() => setAutoRefresh(!autoRefresh)}
            >
              {autoRefresh ? "⏸ Pausar auto-refresh" : "▶ Auto-refresh"}
            </Button>
            <Button variant="outline" size="sm" onClick={fetchData}>
              <RefreshCw className="h-4 w-4 mr-1" />
              Atualizar
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/admin")}>
              ← Voltar
            </Button>
          </div>
        }
      />

      {/* Last update */}
      <div className="text-xs text-slate-500 flex items-center gap-2">
        <Clock className="h-3 w-3" />
        Última atualização: {lastUpdate?.toLocaleTimeString("pt-BR")}
        {autoRefresh && <span className="text-green-600">• Auto-refresh a cada 15s</span>}
      </div>

      {/* Overall Status Banner */}
      <Card className={cn("border-2 p-6", overall.bg)}>
        <div className="flex items-center gap-4">
          <OverallIcon className={cn("h-12 w-12", overall.color)} />
          <div className="flex-1">
            <h2 className={cn("text-2xl font-bold", overall.color)}>{overall.label}</h2>
            <p className="text-sm text-slate-600 mt-1">
              {data.staleCrons} cron(s) atrasado(s) • {data.unknownCrons} nunca rodaram •{" "}
              {data.portais.comErro} portal(is) com erro • {data.webhooks.errors24h} erro(s) de webhook (24h)
            </p>
          </div>
        </div>
      </Card>

      {/* Quick KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <KpiCard icon={Users} label="Usuários" value={data.database.totalUsers} sub={`${data.userAccess.loginCount24h} logins hoje`} />
        <KpiCard icon={Database} label="Organizações" value={data.database.totalOrgs} sub={`${data.database.activeOrgs} ativas`} color={data.database.suspendedOrgs > 0 ? "text-amber-600" : undefined} />
        <KpiCard icon={Globe} label="Portais" value={data.portais.total} sub={`${data.portais.ativos} ativos`} color={data.portais.comErro > 0 ? "text-red-600" : "text-green-600"} />
        <KpiCard icon={Activity} label="Monitores ativos" value={data.database.activeBidMonitors} sub={`${data.database.offlineBidMonitors} offline`} color={data.database.offlineBidMonitors > 0 ? "text-amber-600" : undefined} />
        <KpiCard icon={Bell} label="Alertas (7d)" value={data.alerts.certidaoAlerts7d + data.alerts.atasVencendo + data.alerts.atasVencidas} sub={`${data.alerts.certidoesVencidas} certidões vencidas`} color={data.alerts.certidoesVencidas > 0 ? "text-red-600" : undefined} />
        <KpiCard icon={Zap} label="Webhooks 24h" value={data.webhooks.total24h} sub={`${data.webhooks.errors24h} erros`} color={data.webhooks.errors24h > 0 ? "text-red-600" : undefined} />
      </div>

      {/* Cron Jobs Status */}
      <Card className="p-6">
        <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
          <Server className="h-5 w-5 text-slate-600" />
          Cron Jobs — Processos Automatizados
        </h3>
        <div className="space-y-2">
          {data.crons.map((cron) => {
            const cfg = cronStatusConfig[cron.status];
            const Icon = cfg.icon;
            return (
              <div
                key={cron.key}
                className={cn(
                  "flex items-center gap-3 p-3 rounded-lg border",
                  cfg.bg,
                  "border-slate-200"
                )}
              >
                <Icon className={cn("h-5 w-5 flex-shrink-0", cfg.color)} />
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-sm truncate">{cron.label}</div>
                  <div className="text-xs text-slate-500">{cron.schedule}</div>
                </div>
                <div className="text-right flex-shrink-0">
                  <div className="text-xs font-medium text-slate-700">
                    {formatAge(cron.ageHours)}
                  </div>
                  <div className="text-xs text-slate-400">
                    {formatDateTime(cron.lastActivity)}
                  </div>
                </div>
                <Badge variant="outline" className={cn("flex-shrink-0 text-xs", cfg.color)}>
                  {cfg.label}
                </Badge>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Two columns: User Access + PNCP Sync */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* User Access & Errors */}
        <Card className="p-6">
          <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <Users className="h-5 w-5 text-slate-600" />
            Acesso de Usuários & Suporte
          </h3>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <MiniStat label="Logins (24h)" value={data.userAccess.loginCount24h} color="text-green-600" />
            <MiniStat label="Sessões ativas" value={data.userAccess.activeSessions} />
            <MiniStat label="Usuários inativos" value={data.userAccess.inactiveUsers} color={data.userAccess.inactiveUsers > 0 ? "text-amber-600" : undefined} />
            <MiniStat label="Nunca logaram" value={data.userAccess.usersNeverLoggedIn} color={data.userAccess.usersNeverLoggedIn > 0 ? "text-amber-600" : undefined} />
            <MiniStat label="Sessões expiradas" value={data.userAccess.expiredSessions} color={data.userAccess.expiredSessions > 0 ? "text-amber-600" : undefined} />
            <MiniStat label="Total usuários" value={data.userAccess.totalUsers} />
          </div>
          {data.userAccess.recentLogins.length > 0 && (
            <div>
              <h4 className="text-sm font-medium text-slate-600 mb-2">Últimos logins (24h)</h4>
              <div className="space-y-1 max-h-48 overflow-auto">
                {data.userAccess.recentLogins.map((log: any, i: number) => (
                  <div key={i} className="text-xs flex items-center justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-700 truncate">{log.description || "Login"}</span>
                    <span className="text-slate-400 flex-shrink-0 ml-2">
                      {new Date(log.createdAt).toLocaleString("pt-BR", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>

        {/* PNCP Sync Status */}
        <Card className="p-6">
          <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <Database className="h-5 w-5 text-slate-600" />
            Sincronização PNCP — Homologações, ATAs & Empenhos
          </h3>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <MiniStat label="Homologações" value={data.pncpSync.homologados} color="text-blue-600" />
            <MiniStat label="ATAs publicadas" value={data.pncpSync.atasPublicadas} color="text-blue-600" />
            <MiniStat label="Total ATAs" value={data.pncpSync.totalAtas} />
            <MiniStat label="Total empenhos" value={data.pncpSync.totalCommitments} />
            <MiniStat label="Homolog. (7d)" value={data.pncpSync.recentHomologacoes} color="text-green-600" />
            <MiniStat label="ATAs (7d)" value={data.pncpSync.recentAtas} color="text-green-600" />
            <MiniStat label="Empenhos (7d)" value={data.pncpSync.recentEmpenhos} color="text-green-600" />
            <MiniStat label="Orgs sem CNPJ" value={data.pncpSync.orgsSemCnpj} color={data.pncpSync.orgsSemCnpj > 0 ? "text-amber-600" : undefined} />
          </div>
          <div className="text-xs text-slate-500">
            Última sincronização: <span className="font-medium text-slate-700">{formatDateTime(data.pncpSync.lastSync)}</span>
          </div>
        </Card>
      </div>

      {/* Portal Scrapers + Alerts */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Portal Scrapers */}
        <Card className="p-6">
          <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <Globe className="h-5 w-5 text-slate-600" />
            Portais — Scraping
          </h3>
          <div className="grid grid-cols-3 gap-3 mb-4">
            <MiniStat label="Ativos" value={data.portais.ativos} color="text-green-600" />
            <MiniStat label="Com erro" value={data.portais.comErro} color={data.portais.comErro > 0 ? "text-red-600" : undefined} />
            <MiniStat label="Alertas (24h)" value={data.portais.alertas24h} />
          </div>
          {data.portais.details.length > 0 && (
            <div className="space-y-1 max-h-48 overflow-auto">
              {data.portais.details.map((p: any, i: number) => (
                <div key={i} className={cn(
                  "text-xs flex items-center justify-between py-2 px-3 rounded border",
                  p.lastError ? "bg-red-50 border-red-200" : "bg-slate-50 border-slate-200"
                )}>
                  <div className="flex-1 min-w-0">
                    <span className="font-medium text-slate-700">{p.nome}</span>
                    {p.lastError && (
                      <div className="text-red-600 truncate mt-1">{p.lastError}</div>
                    )}
                  </div>
                  <span className="text-slate-400 flex-shrink-0 ml-2">
                    {formatDateTime(p.lastScrapedAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Alerts: Certidões & ATAs */}
        <Card className="p-6">
          <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <Bell className="h-5 w-5 text-slate-600" />
            Alertas — Certidões & ATAs
          </h3>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <MiniStat label="Certidões vencendo" value={data.alerts.certidoesVencendo} color="text-amber-600" />
            <MiniStat label="Certidões vencidas" value={data.alerts.certidoesVencidas} color={data.alerts.certidoesVencidas > 0 ? "text-red-600" : undefined} />
            <MiniStat label="Alertas cert. (7d)" value={data.alerts.certidaoAlerts7d} />
            <MiniStat label="ATAs vencendo (7d)" value={data.alerts.atasVencendo} color="text-amber-600" />
            <MiniStat label="ATAs vencidas (7d)" value={data.alerts.atasVencidas} color={data.alerts.atasVencidas > 0 ? "text-red-600" : undefined} />
            <MiniStat label="ATAs status vencida" value={data.alerts.atasStatusVencida} color={data.alerts.atasStatusVencida > 0 ? "text-red-600" : undefined} />
          </div>
        </Card>
      </div>

      {/* Trials + Webhooks + Environment */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Trials */}
        <Card className="p-6">
          <h3 className="text-lg font-semibold mb-4">⏳ Trials</h3>
          <div className="space-y-2">
            <MiniStat label="Trials ativos" value={data.trials.active} color="text-green-600" />
            <MiniStat label="Expirando (3 dias)" value={data.trials.expiringSoon} color={data.trials.expiringSoon > 0 ? "text-amber-600" : undefined} />
            <MiniStat label="Expirados (não convertidos)" value={data.trials.expired} color={data.trials.expired > 0 ? "text-red-600" : undefined} />
          </div>
        </Card>

        {/* Webhooks */}
        <Card className="p-6">
          <h3 className="text-lg font-semibold mb-4">🔔 Webhooks MP</h3>
          <div className="space-y-2">
            <MiniStat label="Total (24h)" value={data.webhooks.total24h} />
            <MiniStat label="Erros (24h)" value={data.webhooks.errors24h} color={data.webhooks.errors24h > 0 ? "text-red-600" : "text-green-600"} />
            {data.capacity && (
              <>
                <div className="pt-2 border-t border-slate-100 mt-2">
                  <MiniStat label="Monitores (bid)" value={data.capacity.totalMonitors} />
                  <MiniStat label="URLs únicas" value={data.capacity.uniqueUrls} />
                  <MiniStat label="Capacidade" value={`${data.capacity.capacityPct}%`} color={data.capacity.capacityPct > 80 ? "text-red-600" : data.capacity.capacityPct > 50 ? "text-amber-600" : "text-green-600"} />
                  <MiniStat label="Resp. média" value={`${data.capacity.avgResponseMs}ms`} />
                </div>
              </>
            )}
          </div>
        </Card>

        {/* Environment */}
        <Card className="p-6">
          <h3 className="text-lg font-semibold mb-4">⚙️ Ambiente</h3>
          <div className="space-y-1.5">
            {Object.entries(data.env).map(([key, val]) => (
              <div key={key} className="flex items-center justify-between text-xs">
                <span className="text-slate-600">{key}</span>
                {typeof val === "boolean" ? (
                  <span className={val ? "text-green-600" : "text-red-600"}>
                    {val ? "✓" : "✗"}
                  </span>
                ) : (
                  <span className="text-slate-400 truncate ml-2 max-w-[120px]">{String(val)}</span>
                )}
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Database Stats */}
      <Card className="p-6">
        <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
          <Database className="h-5 w-5 text-slate-600" />
          Estatísticas do Banco
        </h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          <MiniStat label="Total orgs" value={data.database.totalOrgs} />
          <MiniStat label="Ativas" value={data.database.activeOrgs} color="text-green-600" />
          <MiniStat label="Suspensas" value={data.database.suspendedOrgs} color={data.database.suspendedOrgs > 0 ? "text-amber-600" : undefined} />
          <MiniStat label="Canceladas" value={data.database.cancelledOrgs} />
          <MiniStat label="Licitações" value={data.database.totalBids} />
          <MiniStat label="Propostas" value={data.database.totalProposals} />
        </div>
      </Card>
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  sub,
  color,
}: {
  icon: any;
  label: string;
  value: number;
  sub?: string;
  color?: string;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 mb-1">
        <Icon className="h-4 w-4 text-slate-400" />
        <span className="text-xs text-slate-500">{label}</span>
      </div>
      <div className={cn("text-2xl font-bold", color)}>{value}</div>
      {sub && <div className="text-xs text-slate-400 mt-1">{sub}</div>}
    </Card>
  );
}

function MiniStat({
  label,
  value,
  color,
}: {
  label: string;
  value: number | string;
  color?: string;
}) {
  return (
    <div className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-100">
      <span className="text-xs text-slate-500">{label}</span>
      <span className={cn("text-sm font-bold", color)}>{value}</span>
    </div>
  );
}

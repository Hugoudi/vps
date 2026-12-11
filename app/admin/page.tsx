"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";

type OrgPlan = "FREE" | "PROFESSIONAL" | "EMPRESARIAL" | "PERSONALIZADO" | "PRO";
type OrgStatus = "TRIAL" | "ACTIVE" | "SUSPENDED" | "CANCELLED";

type Org = {
  id: string;
  name: string;
  slug: string;
  plan: OrgPlan;
  status: OrgStatus;
  trialEndsAt: string | null;
  maxUsers: number;
  maxBids: number;
  createdAt: string;
  userCount: number;
  bidCount: number;
  lastSeenAt: string | null;
  aiAnalyses: number;
  totalTokens: number;
};

type Kpis = {
  totalOrgs: number;
  activeOrgs: number;
  trialOrgs: number;
  suspendedOrgs: number;
  cancelledOrgs: number;
  estimatedMrr: number;
  totalTokensAllOrgs: number;
  newOrgs30d: number;
  newOrgs7d: number;
  engagedOrgs30d: number;
  convertedOrgs30d: number;
};

type RecentSignup = {
  id: string;
  name: string;
  plan: string;
  status: string;
  createdAt: string;
  userCount: number;
  bidCount: number;
  lastSeenAt: string | null;
};

const PLAN_COLORS: Record<OrgPlan, string> = {
  FREE: "bg-slate-100 text-slate-700 border-slate-200",
  PROFESSIONAL: "bg-blue-100 text-blue-700 border-blue-200",
  PRO: "bg-blue-100 text-blue-700 border-blue-200", // legado
  EMPRESARIAL: "bg-purple-100 text-purple-700 border-purple-200",
  PERSONALIZADO: "bg-amber-100 text-amber-700 border-amber-200",
};

const STATUS_COLORS: Record<OrgStatus, string> = {
  TRIAL: "bg-amber-100 text-amber-700 border-amber-200",
  ACTIVE: "bg-green-100 text-green-700 border-green-200",
  SUSPENDED: "bg-red-100 text-red-700 border-red-200",
  CANCELLED: "bg-slate-100 text-slate-500 border-slate-200",
};

function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  return Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86400000);
}

function timeAgo(dateStr: string | null): string {
  if (!dateStr) return "nunca";
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "agora";
  if (mins < 60) return `há ${mins}min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `há ${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `há ${days}d`;
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}k`;
  return String(n);
}

function KpiCard({ label, value, sub, color }: { label: string; value: string | number; sub?: string; color?: string }) {
  return (
    <Card>
      <CardContent className="pt-5">
        <p className="text-xs text-slate-500 font-medium uppercase tracking-wide">{label}</p>
        <p className={cn("text-3xl font-bold mt-1", color ?? "text-slate-900")}>{value}</p>
        {sub && <p className="text-xs text-slate-400 mt-0.5">{sub}</p>}
      </CardContent>
    </Card>
  );
}

type Pagination = { page: number; totalPages: number; totalItems: number; perPage: number };

export default function AdminDashboardPage() {
  const router = useRouter();
  const [kpis, setKpis] = useState<Kpis | null>(null);
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [trials, setTrials] = useState<Org[]>([]);
  const [recentSignups, setRecentSignups] = useState<RecentSignup[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<OrgStatus | "ALL">("ALL");
  const [pagination, setPagination] = useState<Pagination>({ page: 1, totalPages: 1, totalItems: 0, perPage: 20 });
  const [page, setPage] = useState(1);

  const loadDashboard = useCallback((p: number, s: string, st: OrgStatus | "ALL") => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(p) });
    if (s.trim()) params.set("search", s.trim());
    if (st !== "ALL") params.set("status", st);
    fetch(`/api/admin/dashboard?${params}`)
      .then((r) => {
        if (r.status === 403 || r.status === 401) { setForbidden(true); return null; }
        return r.json();
      })
      .then((data) => {
        if (!data) return;
        setKpis(data.kpis);
        setOrgs(data.organizations);
        setTrials(data.trialsExpiringSoon);
        setRecentSignups(data.recentSignups || []);
        setPagination(data.pagination || { page: 1, totalPages: 1, totalItems: 0, perPage: 20 });
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadDashboard(1, "", "ALL");
  }, [loadDashboard]);

  const handleSearch = () => {
    setPage(1);
    loadDashboard(1, search, statusFilter);
  };

  const handleStatusFilter = (s: OrgStatus | "ALL") => {
    setStatusFilter(s);
    setPage(1);
    loadDashboard(1, search, s);
  };

  const handlePageChange = (newPage: number) => {
    setPage(newPage);
    loadDashboard(newPage, search, statusFilter);
  };

  if (loading) return <div className="p-8 text-slate-500">Carregando dashboard...</div>;
  if (forbidden) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
      <p className="text-2xl font-bold text-slate-700">Acesso negado</p>
      <p className="text-slate-500">Você precisa ser superadmin para acessar esta página.</p>
      <Button variant="outline" onClick={() => router.push("/")}>Voltar ao início</Button>
    </div>
  );

  return (
    <div className="space-y-6 max-w-7xl">
      <PageHeader
        title="Superadmin — Dashboard"
        subtitle={`Visão geral da plataforma · ${new Date().toLocaleDateString("pt-BR")}`}
        breadcrumbs={[{ label: "Início", href: "/" }, { label: "Admin" }, { label: "Dashboard" }]}
        actions={
          <div className="flex gap-2 flex-wrap">
            <Button variant="outline" size="sm" onClick={() => router.push("/admin/feature-flags")}>
              🚀 Feature Flags
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/admin/monitor-capacity")}>
              📊 Capacidade
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/admin/organizations")}>
              Gerenciar organizações
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/admin/users")}>
              👥 Usuários
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/admin/health")}>
              🩺 Diagnóstico
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/admin/templates")}>
              📄 Central de Templates
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/admin/audit-logs")}>
              📋 Logs do Sistema
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/admin/webhook-logs")}>
              🔔 Webhooks Mercado Pago
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/admin/mp-health")}>
              🩺 Monitor MP
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/admin/mp-test-payment")}>
              💳 Teste de Pagamento
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/admin/system-monitor")}>
              🖥️ Monitor do Sistema
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/admin/funnel")}>
              📊 Funil de Conversão
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push("/admin/secrets")}>
              🔐 Cofre de Secrets
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.open("/api/admin/export/organizations", "_blank")}>
              📥 Exportar CSV
            </Button>
          </div>
        }
      />

      {/* KPIs */}
      {kpis && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <KpiCard label="Total orgs" value={kpis.totalOrgs} />
          <KpiCard label="Pagantes ativas" value={kpis.activeOrgs} color="text-green-700" sub="status ACTIVE" />
          <KpiCard label="Em trial" value={kpis.trialOrgs} color="text-amber-700" />
          <KpiCard label="Suspensas" value={kpis.suspendedOrgs} color={kpis.suspendedOrgs > 0 ? "text-red-700" : undefined} />
          <KpiCard
            label="MRR estimado"
            value={`R$ ${kpis.estimatedMrr.toLocaleString("pt-BR")}`}
            sub={`${kpis.activeOrgs} × R$ 397`}
            color="text-blue-700"
          />
          <KpiCard
            label="Tokens IA total"
            value={formatTokens(kpis.totalTokensAllOrgs)}
            sub="acumulado na plataforma"
          />
        </div>
      )}

      {/* Funil de Conversão */}
      {kpis && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">📈 Funil de Conversão (30 dias)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
              <div className="text-center p-3 rounded-xl" style={{ background: "#f8fafc", border: "1px solid #e2e8f0" }}>
                <p className="text-2xl font-bold text-blue-600">{kpis.newOrgs30d}</p>
                <p className="text-xs text-slate-500 mt-1">Cadastros (30d)</p>
              </div>
              <div className="text-center p-3 rounded-xl" style={{ background: "#f8fafc", border: "1px solid #e2e8f0" }}>
                <p className="text-2xl font-bold text-amber-600">{kpis.newOrgs7d}</p>
                <p className="text-xs text-slate-500 mt-1">Cadastros (7d)</p>
              </div>
              <div className="text-center p-3 rounded-xl" style={{ background: "#f8fafc", border: "1px solid #e2e8f0" }}>
                <p className="text-2xl font-bold text-purple-600">{kpis.engagedOrgs30d}</p>
                <p className="text-xs text-slate-500 mt-1">Engajados</p>
                <p className="text-[10px] text-slate-400">{kpis.newOrgs30d > 0 ? `${Math.round(kpis.engagedOrgs30d / kpis.newOrgs30d * 100)}%` : "—"} criaram licitações</p>
              </div>
              <div className="text-center p-3 rounded-xl" style={{ background: "#f0fdf4", border: "1px solid #bbf7d0" }}>
                <p className="text-2xl font-bold text-green-600">{kpis.convertedOrgs30d}</p>
                <p className="text-xs text-slate-500 mt-1">Convertidos</p>
                <p className="text-[10px] text-slate-400">{kpis.newOrgs30d > 0 ? `${Math.round(kpis.convertedOrgs30d / kpis.newOrgs30d * 100)}%` : "—"} pagaram</p>
              </div>
            </div>

            {/* Barra visual do funil */}
            {kpis.newOrgs30d > 0 && (
              <div className="flex items-center gap-1 h-3 rounded-full overflow-hidden" style={{ background: "#f1f5f9" }}>
                <div className="h-full rounded-full transition-all" style={{ width: "100%", background: "#3b82f6" }} />
              </div>
            )}
            {kpis.newOrgs30d > 0 && (
              <div className="flex items-center gap-1 h-3 rounded-full overflow-hidden mt-1" style={{ background: "#f1f5f9" }}>
                <div className="h-full rounded-full transition-all" style={{ width: `${Math.round(kpis.engagedOrgs30d / kpis.newOrgs30d * 100)}%`, background: "#8b5cf6" }} />
              </div>
            )}
            {kpis.newOrgs30d > 0 && (
              <div className="flex items-center gap-1 h-3 rounded-full overflow-hidden mt-1" style={{ background: "#f1f5f9" }}>
                <div className="h-full rounded-full transition-all" style={{ width: `${Math.round(kpis.convertedOrgs30d / kpis.newOrgs30d * 100)}%`, background: "#22c55e" }} />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Cadastros recentes */}
      {recentSignups.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">🆕 Cadastros Recentes (30 dias) — {recentSignups.length}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-slate-50 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">
                    <th className="px-4 py-2.5">Organização</th>
                    <th className="px-4 py-2.5">Plano</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Data</th>
                    <th className="px-4 py-2.5 text-right">Licitações</th>
                    <th className="px-4 py-2.5">Última atividade</th>
                    <th className="px-4 py-2.5">Conversão</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentSignups.map((s) => {
                    const isActive = s.status === "ACTIVE";
                    const hasActivity = !!s.lastSeenAt;
                    const hasBids = s.bidCount > 0;
                    return (
                      <tr key={s.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-900">{s.name}</td>
                        <td className="px-4 py-3">
                          <span className={cn("text-xs font-semibold px-2 py-0.5 rounded-full border", PLAN_COLORS[s.plan as OrgPlan] || "bg-slate-100 text-slate-600 border-slate-200")}>
                            {s.plan}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span className={cn("text-xs font-semibold px-2 py-0.5 rounded-full border", STATUS_COLORS[s.status as OrgStatus] || "bg-slate-100 text-slate-500 border-slate-200")}>
                            {s.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500">{new Date(s.createdAt).toLocaleDateString("pt-BR")}</td>
                        <td className="px-4 py-3 text-right text-xs">
                          <span className={hasBids ? "text-blue-600 font-medium" : "text-slate-300"}>{s.bidCount}</span>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span className={hasActivity ? "text-green-600" : "text-slate-300"}>{s.lastSeenAt ? timeAgo(s.lastSeenAt) : "nunca"}</span>
                        </td>
                        <td className="px-4 py-3">
                          {isActive ? (
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-green-100 text-green-700 border border-green-200">💰 Pagou</span>
                          ) : hasBids ? (
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 border border-purple-200">📊 Engajado</span>
                          ) : hasActivity ? (
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 border border-blue-200">👀 Explorou</span>
                          ) : (
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-400 border border-slate-200">😴 Inativo</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Alertas: trials vencendo */}
      {trials.length > 0 && (
        <Card className="border-amber-300 bg-amber-50">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-amber-800 flex items-center gap-2">
              ⚠️ Trials vencendo nos próximos 7 dias ({trials.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {trials.map((t) => {
                const days = daysUntil(t.trialEndsAt);
                return (
                  <div key={t.id} className={cn(
                    "text-xs px-3 py-1.5 rounded-lg border font-medium",
                    days !== null && days <= 2 ? "bg-red-100 text-red-700 border-red-200" : "bg-amber-100 text-amber-700 border-amber-200"
                  )}>
                    {t.name} — {days === 0 ? "vence hoje" : days === 1 ? "vence amanhã" : `vence em ${days}d`}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tabela de orgs */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center gap-3">
            <Input
              placeholder="Buscar por nome, slug..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSearch()}
              className="max-w-xs h-8 text-sm"
            />
            <Button size="sm" variant="outline" onClick={handleSearch}>Buscar</Button>
            <div className="flex gap-1.5">
              {(["ALL", "ACTIVE", "TRIAL", "SUSPENDED", "CANCELLED"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => handleStatusFilter(s)}
                  className={cn(
                    "text-xs px-2.5 py-1 rounded-full border font-medium transition-colors",
                    statusFilter === s ? "bg-slate-800 text-white border-slate-800" : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                  )}
                >
                  {s === "ALL" ? `Todos (${pagination.totalItems})` : s}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-slate-50 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">
                  <th className="px-4 py-2.5">Organização</th>
                  <th className="px-4 py-2.5">Plano</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Última atividade</th>
                  <th className="px-4 py-2.5 text-right">Usuários</th>
                  <th className="px-4 py-2.5 text-right">Licitações</th>
                  <th className="px-4 py-2.5 text-right">Análises IA</th>
                  <th className="px-4 py-2.5 text-right">Tokens usados</th>
                  <th className="px-4 py-2.5"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orgs.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-400 text-sm">
                      Nenhuma organização encontrada.
                    </td>
                  </tr>
                )}
                {orgs.map((org) => {
                  const trialDays = daysUntil(org.trialEndsAt);
                  const isExpired = org.status === "TRIAL" && trialDays !== null && trialDays < 0;
                  return (
                    <tr key={org.id} className={cn("hover:bg-slate-50", isExpired && "opacity-60")}>
                      <td className="px-4 py-3">
                        <div>
                          <p className="font-medium text-slate-900">{org.name}</p>
                          <p className="text-xs text-slate-400">{org.slug} · criado {new Date(org.createdAt).toLocaleDateString("pt-BR")}</p>
                          {org.status === "TRIAL" && trialDays !== null && (
                            <p className={cn("text-xs font-medium mt-0.5", trialDays < 0 ? "text-red-600" : trialDays <= 3 ? "text-red-500" : "text-amber-600")}>
                              {trialDays < 0 ? `Trial expirou há ${Math.abs(trialDays)}d` : trialDays === 0 ? "Trial expira hoje!" : `Trial: ${trialDays}d restantes`}
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn("text-xs font-semibold px-2 py-0.5 rounded-full border", PLAN_COLORS[org.plan])}>
                          {org.plan}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn("text-xs font-semibold px-2 py-0.5 rounded-full border", STATUS_COLORS[org.status])}>
                          {org.status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn(
                          "text-xs",
                          !org.lastSeenAt ? "text-slate-300" :
                          Date.now() - new Date(org.lastSeenAt).getTime() < 60 * 60 * 1000 ? "text-green-600 font-medium" :
                          Date.now() - new Date(org.lastSeenAt).getTime() < 24 * 60 * 60 * 1000 ? "text-slate-600" : "text-slate-400"
                        )}>
                          {timeAgo(org.lastSeenAt)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-xs text-slate-600">
                        {org.userCount} / {org.maxUsers}
                      </td>
                      <td className="px-4 py-3 text-right text-xs text-slate-600">
                        {org.bidCount} / {org.maxBids >= 999999 ? "∞" : org.maxBids}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span className={cn("text-xs font-medium", org.aiAnalyses > 0 ? "text-blue-600" : "text-slate-300")}>
                          {org.aiAnalyses}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span className={cn("text-xs font-medium", org.totalTokens > 0 ? "text-purple-600" : "text-slate-300")}>
                          {org.totalTokens > 0 ? formatTokens(org.totalTokens) : "—"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs"
                          onClick={() => router.push("/admin/organizations")}
                        >
                          Editar
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Paginação */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center gap-2 justify-end">
          <Button
            variant="outline" size="sm"
            disabled={page <= 1 || loading}
            onClick={() => handlePageChange(page - 1)}
          >
            Anterior
          </Button>
          <span className="text-sm text-slate-500">
            {page} / {pagination.totalPages} ({pagination.totalItems} orgs)
          </span>
          <Button
            variant="outline" size="sm"
            disabled={page >= pagination.totalPages || loading}
            onClick={() => handlePageChange(page + 1)}
          >
            Próxima
          </Button>
        </div>
      )}
    </div>
  );
}

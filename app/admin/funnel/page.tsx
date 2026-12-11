"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, Eye, TrendingUp, TrendingDown, Clock, Mail, Users, DollarSign, AlertTriangle } from "lucide-react";

interface FunnelData {
  period: { daysBack: number; since: string };
  funnel: Array<{ event: string; label: string; count: number; conversionRate: number | null }>;
  eventCounts: Array<{ event: string; stage: string; count: number }>;
  campaigns: Array<{
    id: string; name: string; source: string | null;
    emailsSent: number; emailsOpened: number; emailsClicked: number;
    signups: number; conversions: number;
  }>;
  bySource: Array<{ source: string; count: number }>;
  cohorts: Array<{ month: string; signups: number; converted: number; conversionRate: number }>;
  churnByMonth: Array<{ month: string; cancelled: number; trialExpired: number }>;
  avgTimeToConvertDays: number | null;
  recentEvents: Array<{
    id: string; createdAt: string; stage: string; event: string;
    email: string | null; organizationId: string | null; source: string | null;
  }>;
  customers: Array<{
    key: string;
    email: string | null;
    organizationId: string | null;
    currentEvent: string;
    currentStage: string;
    lastActivity: string;
    firstActivity: string;
    eventCount: number;
    source: string | null;
    daysSinceLastActivity: number;
  }>;
  stageDistribution: Array<{ stage: string; count: number }>;
  eventDistribution: Array<{ event: string; count: number }>;
}

const STAGE_COLORS: Record<string, string> = {
  acquisition: "text-blue-600",
  activation: "text-purple-600",
  conversion: "text-green-600",
  retention: "text-indigo-600",
  churn: "text-red-600",
};

const STAGE_BG: Record<string, string> = {
  acquisition: "bg-blue-100",
  activation: "bg-purple-100",
  conversion: "bg-green-100",
  retention: "bg-indigo-100",
  churn: "bg-red-100",
};

function timeAgo(date: string): string {
  const diff = Date.now() - new Date(date).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `${min}min atrás`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h atrás`;
  const d = Math.floor(h / 24);
  return `${d}d atrás`;
}

export default function AdminFunnelPage() {
  const [data, setData] = useState<FunnelData | null>(null);
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState(30);
  const [journeyEmail, setJourneyEmail] = useState("");
  const [journey, setJourney] = useState<any[] | null>(null);
  const [journeyLoading, setJourneyLoading] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/funnel?days=${days}`);
      const d = await res.json();
      setData(d);
    } catch (e) {
      console.error("Erro ao buscar funil:", e);
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const fetchJourney = async () => {
    if (!journeyEmail.trim()) return;
    setJourneyLoading(true);
    try {
      const res = await fetch(`/api/admin/funnel?email=${encodeURIComponent(journeyEmail.trim())}`);
      const d = await res.json();
      setJourney(d.journey || []);
    } catch (e) {
      console.error("Erro ao buscar jornada:", e);
    } finally {
      setJourneyLoading(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-slate-400">Carregando funil...</div>
      </div>
    );
  }

  if (!data) return null;

  // KPIs do funil
  const emailsSent = data.funnel.find((f) => f.event === "email:sent")?.count ?? 0;
  const emailsOpened = data.funnel.find((f) => f.event === "email:opened")?.count ?? 0;
  const signups = data.funnel.find((f) => f.event === "signup:complete")?.count ?? 0;
  const conversions = data.funnel.find((f) => f.event === "checkout:completed")?.count ?? 0;
  const openRate = emailsSent > 0 ? (emailsOpened / emailsSent) * 100 : 0;
  const signupRate = emailsSent > 0 ? (signups / emailsSent) * 100 : 0;
  const conversionRate = signups > 0 ? (conversions / signups) * 100 : 0;

  return (
    <div className="container mx-auto p-6 space-y-6 max-w-7xl">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Funil de Conversão</h1>
          <p className="text-sm text-slate-500">Atribuição email → signup → pagamento</p>
        </div>
        <div className="flex items-center gap-2">
          {[7, 30, 90, 365].map((d) => (
            <Button
              key={d}
              variant={days === d ? "default" : "outline"}
              size="sm"
              onClick={() => setDays(d)}
            >
              {d}d
            </Button>
          ))}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center gap-2 mb-1">
              <Mail className="h-4 w-4 text-blue-500" />
              <span className="text-xs text-slate-500">Emails enviados</span>
            </div>
            <p className="text-2xl font-bold text-slate-900">{emailsSent}</p>
            <p className="text-xs text-slate-400 mt-1">{openRate.toFixed(1)}% abertura</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center gap-2 mb-1">
              <Users className="h-4 w-4 text-purple-500" />
              <span className="text-xs text-slate-500">Cadastros</span>
            </div>
            <p className="text-2xl font-bold text-slate-900">{signups}</p>
            <p className="text-xs text-slate-400 mt-1">{signupRate.toFixed(1)}% dos emails</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center gap-2 mb-1">
              <DollarSign className="h-4 w-4 text-green-500" />
              <span className="text-xs text-slate-500">Conversões</span>
            </div>
            <p className="text-2xl font-bold text-slate-900">{conversions}</p>
            <p className="text-xs text-slate-400 mt-1">{conversionRate.toFixed(1)}% dos signups</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center gap-2 mb-1">
              <Clock className="h-4 w-4 text-amber-500" />
              <span className="text-xs text-slate-500">Tempo médio</span>
            </div>
            <p className="text-2xl font-bold text-slate-900">
              {data.avgTimeToConvertDays !== null ? `${data.avgTimeToConvertDays}d` : "—"}
            </p>
            <p className="text-xs text-slate-400 mt-1">signup → pagamento</p>
          </CardContent>
        </Card>
      </div>

      {/* Funil visual */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <TrendingUp className="h-4 w-4" /> Funil Sequencial ({days} dias)
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {data.funnel.map((step, i) => {
              const maxCount = data.funnel[0]?.count || 1;
              const width = maxCount > 0 ? (step.count / maxCount) * 100 : 0;
              const colors = ["#3b82f6", "#6366f1", "#8b5cf6", "#a855f7", "#d946ef",
                              "#ec4899", "#f43f5e", "#f97316", "#f59e0b", "#eab308",
                              "#84cc16", "#22c55e", "#10b981", "#06b6d4", "#0ea5e9",
                              "#3b82f6", "#6366f1", "#8b5cf6", "#a855f7", "#d946ef",
                              "#ec4899", "#f43f5e", "#f97316", "#f59e0b", "#eab308",
                              "#84cc16", "#22c55e", "#10b981", "#06b6d4"];
              const color = colors[i] || "#64748b";
              return (
                <div key={step.event} className="flex items-center gap-3">
                  <div className="w-40 text-xs text-slate-600 text-right shrink-0">{step.label}</div>
                  <div className="flex-1 relative">
                    <div className="h-8 rounded-lg bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-lg transition-all flex items-center px-3"
                        style={{ width: `${Math.max(width, 2)}%`, background: color, minWidth: "60px" }}
                      >
                        <span className="text-xs font-bold text-white">{step.count}</span>
                      </div>
                    </div>
                  </div>
                  <div className="w-20 text-xs text-right shrink-0">
                    {step.conversionRate !== null ? (
                      <span className={step.conversionRate >= 10 ? "text-green-600 font-medium" : step.conversionRate >= 3 ? "text-amber-600" : "text-red-600"}>
                        {step.conversionRate.toFixed(1)}%
                      </span>
                    ) : "—"}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Distribuição por etapa (gargalo) */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" /> Onde os clientes estão parados
            </CardTitle>
          </CardHeader>
          <CardContent>
            {data.stageDistribution.length === 0 ? (
              <p className="text-sm text-slate-400">Sem clientes no período</p>
            ) : (
              <div className="space-y-3">
                {data.stageDistribution.map((s) => {
                  const total = data.stageDistribution.reduce((a, b) => a + b.count, 0);
                  const pct = total > 0 ? (s.count / total) * 100 : 0;
                  const colors: Record<string, string> = {
                    acquisition: "#3b82f6",
                    activation: "#8b5cf6",
                    conversion: "#22c55e",
                    retention: "#6366f1",
                    churn: "#ef4444",
                  };
                  const labels: Record<string, string> = {
                    acquisition: "Aquisição",
                    activation: "Ativação",
                    conversion: "Conversão",
                    retention: "Retenção",
                    churn: "Churn",
                  };
                  return (
                    <div key={s.stage}>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-medium text-slate-700">{labels[s.stage] || s.stage}</span>
                        <span className="text-slate-500">{s.count} clientes · {pct.toFixed(0)}%</span>
                      </div>
                      <div className="h-6 rounded-lg bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-lg flex items-center px-2"
                          style={{ width: `${Math.max(pct, 3)}%`, background: colors[s.stage] || "#64748b", minWidth: "40px" }}
                        >
                          <span className="text-xs font-bold text-white">{s.count}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {/* Distribuição por evento exato */}
            {data.eventDistribution.length > 0 && (
              <div className="mt-4 pt-4 border-t border-slate-100">
                <p className="text-xs text-slate-500 mb-2 font-medium">Passo exato do funil (top 10)</p>
                <div className="space-y-1 max-h-48 overflow-y-auto">
                  {data.eventDistribution.slice(0, 10).map((e) => (
                    <div key={e.event} className="flex items-center justify-between text-xs py-1">
                      <span className="text-slate-600 font-mono">{e.event}</span>
                      <span className="text-slate-900 font-medium">{e.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Coortes mensais */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Coortes Mensais (signup → conversão)</CardTitle>
          </CardHeader>
          <CardContent>
            {data.cohorts.length === 0 ? (
              <p className="text-sm text-slate-400">Sem dados de coorte no período</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-slate-500 uppercase">
                    <th className="pb-2">Mês</th>
                    <th className="pb-2 text-right">Signups</th>
                    <th className="pb-2 text-right">Convertidos</th>
                    <th className="pb-2 text-right">Taxa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.cohorts.map((c) => (
                    <tr key={c.month}>
                      <td className="py-2 font-medium">{c.month}</td>
                      <td className="py-2 text-right">{c.signups}</td>
                      <td className="py-2 text-right text-green-600">{c.converted}</td>
                      <td className="py-2 text-right">
                        <span className={c.conversionRate >= 20 ? "text-green-600 font-medium" : c.conversionRate >= 5 ? "text-amber-600" : "text-red-600"}>
                          {c.conversionRate}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>

        {/* Churn */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <TrendingDown className="h-4 w-4" /> Churn por Mês
            </CardTitle>
          </CardHeader>
          <CardContent>
            {data.churnByMonth.length === 0 ? (
              <p className="text-sm text-slate-400">Sem churn no período</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-slate-500 uppercase">
                    <th className="pb-2">Mês</th>
                    <th className="pb-2 text-right">Cancelados</th>
                    <th className="pb-2 text-right">Trial expirado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.churnByMonth.map((c) => (
                    <tr key={c.month}>
                      <td className="py-2 font-medium">{c.month}</td>
                      <td className="py-2 text-right text-red-600">{c.cancelled}</td>
                      <td className="py-2 text-right text-amber-600">{c.trialExpired}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Atribuição por campanha */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Atribuição por Campanha</CardTitle>
        </CardHeader>
        <CardContent>
          {data.campaigns.length === 0 ? (
            <p className="text-sm text-slate-400">Nenhuma campanha registrada ainda</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-slate-500 uppercase">
                    <th className="pb-2">Campanha</th>
                    <th className="pb-2">Source</th>
                    <th className="pb-2 text-right">Enviados</th>
                    <th className="pb-2 text-right">Abertos</th>
                    <th className="pb-2 text-right">Cliques</th>
                    <th className="pb-2 text-right">Signups</th>
                    <th className="pb-2 text-right">Conversões</th>
                    <th className="pb-2 text-right">CTR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.campaigns.map((c) => {
                    const ctr = c.emailsSent > 0 ? (c.conversions / c.emailsSent) * 100 : 0;
                    return (
                      <tr key={c.id} className="hover:bg-slate-50">
                        <td className="py-2 font-medium">{c.name}</td>
                        <td className="py-2 text-xs text-slate-500">{c.source || "—"}</td>
                        <td className="py-2 text-right">{c.emailsSent}</td>
                        <td className="py-2 text-right">{c.emailsOpened}</td>
                        <td className="py-2 text-right">{c.emailsClicked}</td>
                        <td className="py-2 text-right text-purple-600">{c.signups}</td>
                        <td className="py-2 text-right text-green-600 font-medium">{c.conversions}</td>
                        <td className="py-2 text-right text-xs">{ctr.toFixed(1)}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Lista de clientes com etapa atual (visão micro) */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Users className="h-4 w-4" /> Clientes no Funil ({data.customers.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {data.customers.length === 0 ? (
            <p className="text-sm text-slate-400">Nenhum cliente no período</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-slate-500 uppercase">
                    <th className="pb-2">Cliente</th>
                    <th className="pb-2">Etapa atual</th>
                    <th className="pb-2">Passo</th>
                    <th className="pb-2 text-right">Eventos</th>
                    <th className="pb-2 text-right">Última atividade</th>
                    <th className="pb-2">Origem</th>
                    <th className="pb-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.customers.map((c) => {
                    const stageLabels: Record<string, string> = {
                      acquisition: "Aquisição",
                      activation: "Ativação",
                      conversion: "Conversão",
                      retention: "Retenção",
                      churn: "Churn",
                    };
                    const isStuck = c.daysSinceLastActivity > 7 && c.currentStage !== "conversion" && c.currentStage !== "churn";
                    return (
                      <tr key={c.key} className="hover:bg-slate-50">
                        <td className="py-2 font-medium">
                          {c.email || (c.organizationId ? `org:${c.organizationId.slice(0, 8)}…` : "anônimo")}
                        </td>
                        <td className="py-2">
                          <span className={`text-xs font-medium ${STAGE_COLORS[c.currentStage] || "text-slate-600"}`}>
                            {stageLabels[c.currentStage] || c.currentStage}
                          </span>
                        </td>
                        <td className="py-2 text-xs font-mono text-slate-600">{c.currentEvent}</td>
                        <td className="py-2 text-right text-xs text-slate-500">{c.eventCount}</td>
                        <td className="py-2 text-right text-xs">
                          <span className={isStuck ? "text-red-600 font-medium" : "text-slate-500"}>
                            {timeAgo(c.lastActivity)}
                          </span>
                        </td>
                        <td className="py-2 text-xs text-slate-400">{c.source || "—"}</td>
                        <td className="py-2 text-right">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setJourneyEmail(c.email || "");
                              if (c.email) {
                                setJourneyLoading(true);
                                fetch(`/api/admin/funnel?email=${encodeURIComponent(c.email)}`)
                                  .then((r) => r.json())
                                  .then((d) => setJourney(d.journey || []))
                                  .catch(() => setJourney([]))
                                  .finally(() => setJourneyLoading(false));
                              }
                            }}
                            className="h-7 px-2 text-xs"
                          >
                            <Eye className="h-3 w-3" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Jornada individual */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Search className="h-4 w-4" /> Jornada Individual
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2 mb-4">
            <Input
              placeholder="email do lead..."
              value={journeyEmail}
              onChange={(e) => setJourneyEmail(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && fetchJourney()}
              className="max-w-xs w-full"
            />
            <Button onClick={fetchJourney} disabled={journeyLoading} size="sm">
              <Eye className="h-4 w-4 mr-1" /> Ver jornada
            </Button>
          </div>
          {journey && (
            <div className="space-y-1">
              {journey.length === 0 ? (
                <p className="text-sm text-slate-400">Nenhum evento encontrado para este email</p>
              ) : (
                journey.map((e, i) => (
                  <div key={e.id} className="flex items-center gap-3 text-xs py-1.5 px-2 rounded hover:bg-slate-50">
                    <div className={`w-2 h-2 rounded-full ${STAGE_BG[e.stage] || "bg-slate-200"}`} />
                    <span className="text-slate-400 w-32 shrink-0">{timeAgo(e.createdAt)}</span>
                    <span className={`font-medium ${STAGE_COLORS[e.stage] || "text-slate-600"}`}>{e.event}</span>
                    {e.source && <span className="text-slate-400">via {e.source}</span>}
                    {e.organizationId && <span className="text-slate-400">org: {e.organizationId.slice(0, 8)}...</span>}
                  </div>
                ))
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Eventos recentes */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Eventos Recentes (timeline)</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-1 max-h-96 overflow-y-auto">
            {data.recentEvents.length === 0 ? (
              <p className="text-sm text-slate-400">Nenhum evento registrado ainda</p>
            ) : (
              data.recentEvents.map((e) => (
                <div key={e.id} className="flex items-center gap-3 text-xs py-1.5 px-2 rounded hover:bg-slate-50">
                  <div className={`w-2 h-2 rounded-full ${STAGE_BG[e.stage] || "bg-slate-200"}`} />
                  <span className="text-slate-400 w-32 shrink-0">{timeAgo(e.createdAt)}</span>
                  <span className={`font-medium ${STAGE_COLORS[e.stage] || "text-slate-600"}`}>{e.event}</span>
                  {e.email && <span className="text-slate-500">{e.email}</span>}
                  {e.source && <span className="text-slate-400">via {e.source}</span>}
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

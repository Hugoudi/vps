"use client";

import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Trophy, TrendingDown, Clock, Target, Building2, BarChart2, Loader2 } from "lucide-react";

type PerformanceData = {
  total: number;
  ganhas: number;
  perdidas: number;
  andamento: number;
  taxaVitoria: number | null;
  topOrgaos: Array<{ orgao: string; ganhas: number; total: number; taxa: number }>;
  evolucaoMensal: Array<{ mes: string; ganhas: number; perdidas: number; total: number }>;
};

function fmtPct(v: number | null) {
  if (v === null) return "—";
  return `${v}%`;
}

function BarMini({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export default function MeuDesempenhoPage() {
  const { data, isLoading, error } = useQuery<PerformanceData>({
    queryKey: ["performance"],
    queryFn: () => fetch("/api/dashboard/performance").then((r) => r.json()),
    staleTime: 5 * 60_000,
  });

  if (isLoading) {
    return (
      <div className="p-6 flex items-center gap-2 text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        Carregando desempenho…
      </div>
    );
  }

  if (error || !data) {
    return <div className="p-6 text-red-500">Erro ao carregar dados de desempenho.</div>;
  }

  const maxMensal = Math.max(...data.evolucaoMensal.map((m) => m.total), 1);

  return (
    <div className="p-4 md:p-6 space-y-6">
      <PageHeader
        title="Meu Desempenho"
        subtitle="Taxa de vitória, evolução mensal e melhores órgãos"
      />

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-1">
              <Target className="w-4 h-4 text-slate-500" />
              <span className="text-xs font-semibold text-slate-600">Total Participações</span>
            </div>
            <p className="text-3xl font-black text-slate-800">{data.total}</p>
          </CardContent>
        </Card>

        <Card className="border-green-200 bg-green-50">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-1">
              <Trophy className="w-4 h-4 text-green-600" />
              <span className="text-xs font-semibold text-green-700">Ganhas</span>
            </div>
            <p className="text-3xl font-black text-green-800">{data.ganhas}</p>
          </CardContent>
        </Card>

        <Card className="border-red-200 bg-red-50">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-1">
              <TrendingDown className="w-4 h-4 text-red-500" />
              <span className="text-xs font-semibold text-red-600">Perdidas</span>
            </div>
            <p className="text-3xl font-black text-red-700">{data.perdidas}</p>
          </CardContent>
        </Card>

        <Card className={`border-2 ${data.taxaVitoria !== null && data.taxaVitoria >= 50 ? "border-green-400 bg-green-50" : data.taxaVitoria !== null && data.taxaVitoria >= 25 ? "border-yellow-400 bg-yellow-50" : "border-slate-200"}`}>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-1">
              <BarChart2 className="w-4 h-4 text-slate-600" />
              <span className="text-xs font-semibold text-slate-600">Taxa de Vitória</span>
            </div>
            <p className={`text-3xl font-black ${data.taxaVitoria !== null && data.taxaVitoria >= 50 ? "text-green-700" : data.taxaVitoria !== null && data.taxaVitoria >= 25 ? "text-yellow-700" : "text-slate-700"}`}>
              {fmtPct(data.taxaVitoria)}
            </p>
            {data.taxaVitoria === null && (
              <p className="text-[10px] text-slate-400 mt-1">registre resultados para calcular</p>
            )}
          </CardContent>
        </Card>
      </div>

      {data.andamento > 0 && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-blue-50 border border-blue-200 text-sm text-blue-700">
          <Clock className="w-4 h-4 shrink-0" />
          <span><strong>{data.andamento}</strong> licitação(ões) ainda em andamento — resultado pendente</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Evolução Mensal */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-slate-700 flex items-center gap-2">
              <BarChart2 className="w-4 h-4" /> Evolução — últimos 12 meses
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.evolucaoMensal.every((m) => m.total === 0) ? (
              <p className="text-sm text-slate-400 text-center py-4">Nenhuma participação nos últimos 12 meses</p>
            ) : (
              data.evolucaoMensal.map((m) => (
                <div key={m.mes} className="grid grid-cols-[60px_1fr_80px] items-center gap-2">
                  <span className="text-[11px] text-slate-500 uppercase font-medium">{m.mes}</span>
                  <div className="space-y-0.5">
                    {m.ganhas > 0 && (
                      <BarMini value={m.ganhas} max={maxMensal} color="bg-green-400" />
                    )}
                    {m.perdidas > 0 && (
                      <BarMini value={m.perdidas} max={maxMensal} color="bg-red-300" />
                    )}
                    {m.total === 0 && (
                      <BarMini value={0} max={1} color="bg-slate-200" />
                    )}
                  </div>
                  <div className="flex gap-1 justify-end">
                    {m.ganhas > 0 && <Badge variant="success" className="text-[10px] px-1 py-0">{m.ganhas}G</Badge>}
                    {m.perdidas > 0 && <Badge variant="destructive" className="text-[10px] px-1 py-0">{m.perdidas}P</Badge>}
                    {m.total === 0 && <span className="text-[10px] text-slate-300">—</span>}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Top Órgãos */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-slate-700 flex items-center gap-2">
              <Building2 className="w-4 h-4" /> Melhores Órgãos
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.topOrgaos.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-4">Nenhuma vitória registrada ainda</p>
            ) : (
              data.topOrgaos.map((o, i) => (
                <div key={o.orgao} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[11px] font-bold text-slate-400 w-4">{i + 1}</span>
                      <span className="text-xs font-medium text-slate-700 truncate">{o.orgao}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 ml-2">
                      <span className="text-[11px] text-slate-500">{o.ganhas}/{o.total}</span>
                      <Badge
                        variant={o.taxa >= 50 ? "success" : o.taxa >= 25 ? "secondary" : "destructive"}
                        className="text-[10px] px-1.5 py-0"
                      >
                        {o.taxa}%
                      </Badge>
                    </div>
                  </div>
                  <BarMini value={o.ganhas} max={Math.max(...data.topOrgaos.map(x => x.total), 1)} color="bg-green-400" />
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {data.total === 0 && (
        <Card className="border-dashed border-slate-300">
          <CardContent className="p-8 text-center space-y-2">
            <Trophy className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-slate-500 font-medium">Nenhuma participação registrada ainda</p>
            <p className="text-sm text-slate-400">
              Registre suas propostas em <strong>Licitações → Propostas</strong> e marque os resultados para ver seu desempenho aqui.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

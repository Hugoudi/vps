"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Building2, Radar, Database, ExternalLink, Filter } from "lucide-react";
import { fmtCurrency, fmtDate } from "./utils";
import type { RadarEntry } from "./types";

type RadarResponse = {
  radar: RadarEntry[];
  stale?: boolean;
  staleReason?: string;
};

const UFS = [
  { sigla: "todos", nome: "Todos os estados" },
  { sigla: "AC", nome: "Acre" },
  { sigla: "AL", nome: "Alagoas" },
  { sigla: "AP", nome: "Amapá" },
  { sigla: "AM", nome: "Amazonas" },
  { sigla: "BA", nome: "Bahia" },
  { sigla: "CE", nome: "Ceará" },
  { sigla: "DF", nome: "Distrito Federal" },
  { sigla: "ES", nome: "Espírito Santo" },
  { sigla: "GO", nome: "Goiás" },
  { sigla: "MA", nome: "Maranhão" },
  { sigla: "MT", nome: "Mato Grosso" },
  { sigla: "MS", nome: "Mato Grosso do Sul" },
  { sigla: "MG", nome: "Minas Gerais" },
  { sigla: "PA", nome: "Pará" },
  { sigla: "PB", nome: "Paraíba" },
  { sigla: "PR", nome: "Paraná" },
  { sigla: "PE", nome: "Pernambuco" },
  { sigla: "PI", nome: "Piauí" },
  { sigla: "RJ", nome: "Rio de Janeiro" },
  { sigla: "RN", nome: "Rio Grande do Norte" },
  { sigla: "RS", nome: "Rio Grande do Sul" },
  { sigla: "RO", nome: "Rondônia" },
  { sigla: "RR", nome: "Roraima" },
  { sigla: "SC", nome: "Santa Catarina" },
  { sigla: "SP", nome: "São Paulo" },
  { sigla: "SE", nome: "Sergipe" },
  { sigla: "TO", nome: "Tocantins" },
];

export function TabRadar() {
  const [uf, setUf] = useState<string>("todos");

  const { data: radarData, isLoading, isFetching } = useQuery<RadarResponse>({
    queryKey: ["radar-orgao", uf],
    queryFn: () => fetch(`/api/market-price/radar-orgao?uf=${uf}`).then((r) => r.json()),
    staleTime: 5 * 60_000,
  });

  const radar = radarData?.radar ?? [];
  const isStale = radarData?.stale ?? false;
  const loading = isLoading || (isFetching && radar.length === 0);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base flex-wrap">
            <Radar className="w-4 h-4" />
            Radar por Órgão
            <Badge variant="outline" className="ml-auto text-[10px]">{radar.length} detectados</Badge>
            {isStale && (
              <Badge variant="destructive" className="text-[10px]">Dados desatualizados</Badge>
            )}
          </CardTitle>
          <div className="flex items-center gap-2 mt-2">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-xs text-slate-500">Estado:</span>
            <select
              value={uf}
              onChange={(e) => setUf(e.target.value)}
              className="text-xs border border-slate-200 rounded px-2 py-1 bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              {UFS.map((u) => (
                <option key={u.sigla} value={u.sigla}>{u.sigla === "todos" ? "UF" : u.sigla}</option>
              ))}
            </select>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-slate-500 py-4">
              <div className="w-4 h-4 border-2 border-slate-300 border-t-blue-500 rounded-full animate-spin" />
              Carregando radar{uf !== "todos" ? ` (${uf})...` : "..."}
            </div>
          ) : radar.length === 0 ? (
            <p className="text-sm text-slate-500">
              {uf !== "todos"
                ? `Nenhum órgão encontrado para ${UFS.find((u) => u.sigla === uf)?.nome ?? uf}.`
                : "Sem dados de radar no momento."}
            </p>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-slate-500">
                💡 Órgãos com padrões de compra recorrentes identificados automaticamente
                {uf !== "todos" && (
                  <span className="ml-1 font-medium text-blue-600">
                    — {UFS.find((u) => u.sigla === uf)?.nome ?? uf}
                  </span>
                )}
              </p>
              {radar.map((r, i) => (
                <div key={`${r.orgaoNome}-${i}`} className="rounded-lg border border-slate-200 p-3 hover:border-blue-300 transition-colors">
                  <div className="flex items-center gap-2 mb-1">
                    <Building2 className="w-3.5 h-3.5 text-slate-500" />
                    <p className="text-sm font-semibold text-slate-800 truncate">{r.orgaoNome}</p>
                    {r.lastUrl && (
                      <a
                        href={r.lastUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ml-auto text-[10px] text-blue-600 hover:underline flex items-center gap-0.5"
                        title="Ver no PNCP"
                      >
                        PNCP <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  <div className="flex items-center gap-2 mb-2 flex-wrap">
                    <Badge variant="outline" className="text-[10px]">{r.keyword}</Badge>
                    {r.uf && (
                      <Badge variant="secondary" className="text-[10px] bg-blue-100 text-blue-800">
                        {r.uf}
                      </Badge>
                    )}
                    <span className="text-xs text-slate-500">{r.ocorrencias} ocorrência(s)</span>
                    <Badge variant="secondary" className="text-[10px] bg-green-100 text-green-800">
                      {r.intervaloDias}d ciclo
                    </Badge>
                    <span className="text-[10px] text-slate-400 flex items-center gap-0.5">
                      <Database className="w-3 h-3" />
                      {r.fonteDados ?? "PNCP"}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs text-slate-600">
                    <span>Próxima: {fmtDate(r.proximaEstimada)}</span>
                    <span className="font-medium">{fmtCurrency(r.valorTotalAccumulado)}</span>
                  </div>
                  {r.atualizadoEm && (
                    <div className="text-[10px] text-slate-400 mt-1">
                      Atualizado: {new Date(r.atualizadoEm).toLocaleString("pt-BR")}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

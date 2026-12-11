"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { BrazilMap } from "@/app/components/BrazilMap";
import { fmtCurrency, UFS } from "./utils";
import type { NichosRegionData } from "./types";

type TabelaItem = {
  numeroControle: string;
  produto: string;
  marca: string;
  modelo: string;
  valor: number | null;
  uf: string;
  orgao: string;
  data: string;
};
type TabelaData = {
  total: number;
  stats: { valorMedio: number; valorMinimo: number; valorMaximo: number };
  topMarcas: { marca: string; ocorrencias: number; valorMedio: number }[];
  itens: TabelaItem[];
};

export function TabNichos() {
  const [nichoSearch, setNichoSearch] = useState("");
  const [nichoApplied, setNichoApplied] = useState("");
  const [tabelaUf, setTabelaUf] = useState("");
  const [estadoSelecionado, setEstadoSelecionado] = useState<string | null>(null);

  const tabelaParams = new URLSearchParams({
    produto: nichoApplied,
    ...(tabelaUf ? { uf: tabelaUf } : {}),
  });

  const { data: tabelaData, isFetching: loadingTabela } = useQuery<TabelaData>({
    queryKey: ["nichos-tabela", nichoApplied, tabelaUf],
    queryFn: () => fetch(`/api/market-price/tabela?q=${encodeURIComponent(nichoApplied)}${tabelaUf ? `&uf=${tabelaUf}` : ""}`).then((r) => r.json()),
    enabled: nichoApplied.length > 0,
    staleTime: 15 * 60_000,
  });

  const { data: nichosData, isFetching: loadingNichos } = useQuery<NichosRegionData>({
    queryKey: ["nichos-region", nichoApplied],
    queryFn: () => fetch(`/api/market-price/top-nichos-regiao?ano=${new Date().getFullYear()}&limit=10${nichoApplied ? `&q=${encodeURIComponent(nichoApplied)}` : ""}`).then((r) => r.json()),
    staleTime: 30 * 60_000,
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Radar: Top Nichos por Região</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2">
          <Input
            placeholder="Buscar produto específico: ex. notebook, impressora, cadeira"
            value={nichoSearch}
            onChange={(e) => setNichoSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && setNichoApplied(nichoSearch.trim())}
            className="flex-1"
          />
          <button
            onClick={() => setNichoApplied(nichoSearch.trim())}
            className="px-4 py-2 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700"
          >Buscar</button>
          {nichoApplied && (
            <button
              onClick={() => { setNichoApplied(""); setNichoSearch(""); }}
              className="px-3 py-2 bg-slate-200 text-slate-600 text-sm rounded-lg hover:bg-slate-300"
            >✕</button>
          )}
        </div>

        {nichoApplied && (
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-xs text-blue-600 bg-blue-50 rounded px-3 py-1 flex-1">
              Resultados para <strong>"{nichoApplied}"</strong> — valores reais de contratos homologados
            </p>
            <select
              value={tabelaUf}
              onChange={(e) => setTabelaUf(e.target.value)}
              className="text-xs border rounded px-2 py-1"
            >
              <option value="">Todos os estados</option>
              {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
        )}

        {nichoApplied && (
          <div className="space-y-3">
            {loadingTabela && <p className="text-sm text-slate-500">Buscando contratos...</p>}
            {!loadingTabela && tabelaData && (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  <div className="p-3 bg-slate-50 rounded-lg text-center">
                    <p className="text-xs text-slate-500">Contratos</p>
                    <p className="text-xl font-bold text-slate-800">{tabelaData.total}</p>
                  </div>
                  <div className="p-3 bg-emerald-50 rounded-lg text-center">
                    <p className="text-xs text-slate-500">Valor médio</p>
                    <p className="text-xl font-bold text-emerald-700">{fmtCurrency(tabelaData.stats.valorMedio)}</p>
                  </div>
                  <div className="p-3 bg-blue-50 rounded-lg text-center">
                    <p className="text-xs text-slate-500">Menor valor</p>
                    <p className="text-xl font-bold text-blue-700">{fmtCurrency(tabelaData.stats.valorMinimo)}</p>
                  </div>
                  <div className="p-3 bg-amber-50 rounded-lg text-center">
                    <p className="text-xs text-slate-500">Maior valor</p>
                    <p className="text-xl font-bold text-amber-700">{fmtCurrency(tabelaData.stats.valorMaximo)}</p>
                  </div>
                </div>

                {tabelaData.topMarcas.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {tabelaData.topMarcas.map((m) => (
                      <button
                        key={m.marca}
                        onClick={() => setTabelaUf("")}
                        className="flex items-center gap-1 px-3 py-1 bg-white border rounded-full text-xs hover:border-blue-400"
                      >
                        <span className="font-bold">{m.marca}</span>
                        <span className="text-slate-500">{m.ocorrencias}x</span>
                        <span className="text-emerald-700 font-semibold">{fmtCurrency(m.valorMedio)}</span>
                      </button>
                    ))}
                  </div>
                )}

                {tabelaData.itens.length > 0 ? (
                  <div className="overflow-auto rounded-lg border">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-100 text-slate-600 text-xs uppercase">
                        <tr>
                          <th className="px-3 py-2 text-left">Produto</th>
                          <th className="px-3 py-2 text-left">Marca</th>
                          <th className="px-3 py-2 text-left">Modelo</th>
                          <th className="px-3 py-2 text-right">Valor</th>
                          <th className="px-3 py-2 text-center">UF</th>
                          <th className="px-3 py-2 text-left hidden md:table-cell">Órgão</th>
                          <th className="px-3 py-2 text-left hidden lg:table-cell">Data</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tabelaData.itens.map((item, i) => (
                          <tr key={item.numeroControle + i} className="border-t hover:bg-slate-50">
                            <td className="px-3 py-2 font-medium text-slate-700">{item.produto}</td>
                            <td className="px-3 py-2">
                              {item.marca !== "—"
                                ? <span className="px-2 py-0.5 bg-blue-100 text-blue-700 rounded text-xs font-semibold">{item.marca}</span>
                                : <span className="text-slate-300">—</span>}
                            </td>
                            <td className="px-3 py-2 text-slate-600 max-w-[180px] truncate" title={item.modelo}>{item.modelo}</td>
                            <td className="px-3 py-2 text-right font-bold text-emerald-700">
                              {item.valor ? fmtCurrency(item.valor) : "—"}
                            </td>
                            <td className="px-3 py-2 text-center">
                              <span className="text-xs font-mono bg-slate-100 px-1 rounded">{item.uf}</span>
                            </td>
                            <td className="px-3 py-2 text-slate-500 text-xs hidden md:table-cell max-w-[200px] truncate" title={item.orgao}>{item.orgao}</td>
                            <td className="px-3 py-2 text-slate-400 text-xs hidden lg:table-cell">{item.data}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-sm text-amber-600 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                    Nenhum contrato encontrado para "{nichoApplied}". O cache precisa ser populado — aguarde o cron ou dispare manualmente.
                  </p>
                )}
              </>
            )}
          </div>
        )}

        {loadingNichos && !nichoApplied && <p className="text-sm text-slate-500">Calculando nichos por UF...</p>}

        {!loadingNichos && (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 bg-blue-50 rounded-lg">
                <p className="text-sm text-slate-600">UFs com sinal</p>
                <p className="text-2xl font-bold text-blue-600">{nichosData?.totalRegioes ?? 0}</p>
              </div>
              <div className="p-4 bg-indigo-50 rounded-lg">
                <p className="text-sm text-slate-600">Ocorrências consideradas</p>
                <p className="text-2xl font-bold text-indigo-600">{nichosData?.totalRegistros ?? 0}</p>
              </div>
              <div className="p-4 bg-emerald-50 rounded-lg">
                <p className="text-sm text-slate-600">Ano-base</p>
                <p className="text-2xl font-bold text-emerald-600">{nichosData?.ano ?? new Date().getFullYear()}</p>
              </div>
            </div>

            {(!nichosData || nichosData.regioes.length === 0) && (
              <p className="text-sm text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
                ⚠️ Sem dados do PNCP no momento. O mapa mostra os estados disponíveis — clique para explorar quando houver dados.
              </p>
            )}

            <BrazilMap
              data={nichosData?.regioes ?? []}
              onEstadoClick={setEstadoSelecionado}
              selectedEstado={estadoSelecionado}
            />

            {estadoSelecionado && (() => {
              const regiao = nichosData?.regioes.find((r) => r.uf === estadoSelecionado);
              if (!regiao) return null;
              return (
                <div className="border rounded-lg p-4 space-y-3">
                  <h3 className="font-semibold text-slate-800">📍 {estadoSelecionado} — top nichos</h3>
                  {regiao.nichos.map((n) => (
                    <div key={n.nicho} className="border rounded-lg p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-700">{n.nicho}</span>
                        <div className="flex gap-3 text-sm">
                          <span className="text-slate-500">{n.ocorrencias} licitações</span>
                          <span className="font-bold text-emerald-700">{fmtCurrency(n.precoMedio)} médio</span>
                          <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                            n.tendencia === "alta" ? "bg-green-100 text-green-700" :
                            n.tendencia === "queda" ? "bg-red-100 text-red-700" :
                            "bg-slate-100 text-slate-600"
                          }`}>{n.tendencia === "alta" ? "📈 alta" : n.tendencia === "queda" ? "📉 queda" : "stable"}</span>
                        </div>
                      </div>
                      {n.marcas && n.marcas.length > 0 && (
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                          {n.marcas.map((m) => (
                            <div key={m.marca} className="bg-slate-50 rounded p-2 text-xs">
                              <p className="font-bold text-slate-700">{m.marca}</p>
                              <p className="text-emerald-700 font-semibold">{fmtCurrency(m.precoMedio)}</p>
                              <p className="text-slate-500">{m.ocorrencias}x</p>
                              {m.modelos.length > 0 && (
                                <p className="text-slate-400 truncate" title={m.modelos.join(", ")}>{m.modelos[0]}</p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              );
            })()}
          </>
        )}
      </CardContent>
    </Card>
  );
}

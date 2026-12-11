"use client";

import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Search, Loader2, Microscope } from "lucide-react";
import { fmtCurrency, formatCnpj, UFS } from "./utils";
import type { CompetitorData, WinnersData } from "./types";

export function TabCompetidores() {
  const anoAtual = new Date().getFullYear();
  const [termoCompetidor, setTermoCompetidor] = useState("");
  const [ufCompetidor, setUfCompetidor] = useState("");
  const [anoCompetidor, setAnoCompetidor] = useState(String(anoAtual));
  const [modoCompetidor, setModoCompetidor] = useState<"demanda" | "vencedores">("vencedores");
  const [competidorSearchTrigger, setCompetidorSearchTrigger] = useState(0);
  const [competitorAppliedFilters, setCompetitorAppliedFilters] = useState<{
    termo: string; uf: string; dataInicio: string; dataFim: string; modo: "demanda" | "vencedores";
  } | null>(null);
  const [winnersLoading, setWinnersLoading] = useState(false);
  const [winnersProgress, setWinnersProgress] = useState<{ atual: number; total: number; mesAtual: string } | null>(null);
  const [winnersAccum, setWinnersAccum] = useState<WinnersData | null>(null);
  const [winnersError, setWinnersError] = useState<string | null>(null);
  const [fornecedorExpandido, setFornecedorExpandido] = useState<string | null>(null);
  const [deepScanLoading, setDeepScanLoading] = useState(false);
  const [deepScanMsg, setDeepScanMsg] = useState<string | null>(null);

  const { data: competitorData, isLoading: loadingCompetitors } = useQuery<CompetitorData>({
    queryKey: ["competitors-data", competitorAppliedFilters, competidorSearchTrigger],
    queryFn: () =>
      fetch(`/api/competitors/analyze?termo=${encodeURIComponent(competitorAppliedFilters?.termo ?? "")}&uf=${encodeURIComponent(competitorAppliedFilters?.uf ?? "")}&dataInicio=${competitorAppliedFilters?.dataInicio ?? ""}&dataFim=${competitorAppliedFilters?.dataFim ?? ""}`)
        .then((r) => {
          if (!r.ok && r.headers.get("content-type")?.includes("text/html")) {
            throw new Error(r.status === 403 ? "Acesso negado. Verifique o status da sua assinatura." : `Erro do servidor (${r.status})`);
          }
          return r.json();
        }),
    staleTime: 10 * 60_000,
    enabled: competitorAppliedFilters?.modo === "demanda" && competidorSearchTrigger > 0 && ((competitorAppliedFilters?.termo?.length ?? 0) >= 2 || (competitorAppliedFilters?.uf?.length ?? 0) === 2),
  });

  useEffect(() => {
    if (!competitorAppliedFilters || competitorAppliedFilters.modo !== "vencedores" || competidorSearchTrigger === 0) return;
    if ((competitorAppliedFilters.termo?.length ?? 0) < 2) return;
    let cancelled = false;
    const run = async () => {
      setWinnersLoading(true);
      setWinnersError(null);
      setWinnersAccum(null);
      setWinnersProgress({ atual: 1, total: 1, mesAtual: "Buscando contratos..." });
      try {
        const url = `/api/competitors/winners?termo=${encodeURIComponent(competitorAppliedFilters.termo)}&uf=${encodeURIComponent(competitorAppliedFilters.uf)}&dataInicio=${competitorAppliedFilters.dataInicio}&dataFim=${competitorAppliedFilters.dataFim}`;
        const res = await fetch(url);
        if (!res.ok && res.headers.get("content-type")?.includes("text/html")) {
          throw new Error(res.status === 403 ? "Acesso negado. Verifique o status da sua assinatura." : `Erro do servidor (${res.status})`);
        }
        const data: WinnersData = await res.json();
        if (!cancelled) {
          if (data.error) setWinnersError(data.error);
          else setWinnersAccum(data);
          setWinnersLoading(false);
          setWinnersProgress(null);
        }
      } catch (e) {
        if (!cancelled) { setWinnersError(e instanceof Error ? e.message : "Erro ao buscar fornecedores"); setWinnersLoading(false); setWinnersProgress(null); }
      }
    };
    run();
    return () => { cancelled = true; };
  }, [competitorAppliedFilters, competidorSearchTrigger]);

  const handleSearch = () => {
    const ano = parseInt(anoCompetidor, 10);
    setCompetitorAppliedFilters({ termo: termoCompetidor, uf: ufCompetidor, dataInicio: `${ano}-01-01`, dataFim: `${ano}-12-31`, modo: modoCompetidor });
    setCompetidorSearchTrigger((p) => p + 1);
  };

  return (
    <Card>
      <CardHeader><CardTitle>Análise de Concorrentes</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2 p-1 bg-slate-100 rounded-lg">
          <button onClick={() => setModoCompetidor("vencedores")} className={`flex-1 px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${modoCompetidor === "vencedores" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
            🏆 Vencedores (Dados Reais)
          </button>
          <button onClick={() => setModoCompetidor("demanda")} className={`flex-1 px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${modoCompetidor === "demanda" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
            📊 Demanda por Órgão
          </button>
        </div>

        <div className="flex flex-col md:flex-row gap-2">
          <Input placeholder="Produto/Serviço (ex: notebook, veículo)" value={termoCompetidor} onChange={(e) => setTermoCompetidor(e.target.value)} className="flex-1" />
          <select value={ufCompetidor} onChange={(e) => setUfCompetidor(e.target.value)} className="px-3 py-2 text-sm border rounded-md bg-white w-full md:w-28">
            <option value="">Todas UFs</option>
            {UFS.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
          </select>
          <select value={anoCompetidor} onChange={(e) => setAnoCompetidor(e.target.value)} className="px-3 py-2 text-sm border rounded-md bg-white w-full md:w-24">
            {[2026, 2025, 2024, 2023].map((a) => <option key={a} value={String(a)}>{a}</option>)}
          </select>
          <Button onClick={handleSearch} disabled={termoCompetidor.length < 2 && ufCompetidor.length !== 2} className="px-4">
            <Search className="w-4 h-4 mr-2" /> Buscar
          </Button>
        </div>
        {competidorSearchTrigger === 0 && <p className="text-xs text-slate-500">Digite um termo ou selecione uma UF e clique em "Buscar" para pesquisar.</p>}

        {modoCompetidor === "vencedores" && (
          <>
            {winnersLoading && (
              <div className="flex items-center gap-2 text-sm text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin" />
                {winnersProgress ? `Buscando mês ${winnersProgress.atual}/${winnersProgress.total}: ${winnersProgress.mesAtual}...` : "Iniciando busca..."}
              </div>
            )}
            {winnersError && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">⚠️ {winnersError}</p>}
            {winnersAccum && !winnersAccum.error && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <div className="p-4 bg-slate-50 rounded-lg">
                    <p className="text-sm text-slate-600">Período</p>
                    <p className="text-lg font-bold">{winnersAccum.periodo}</p>
                    <p className="text-xs text-slate-400">{winnersAccum.totalContratosEncontrados} encontrados</p>
                  </div>
                  <div className="p-4 bg-slate-50 rounded-lg">
                    <p className="text-sm text-slate-600">Contratos com o Termo</p>
                    <p className="text-2xl font-bold">{winnersAccum.totalContratosAnalisados}</p>
                    <p className="text-xs text-slate-400">contratos filtrados</p>
                  </div>
                  <div className="p-4 bg-slate-50 rounded-lg">
                    <p className="text-sm text-slate-600">Fornecedores</p>
                    <p className="text-2xl font-bold">{winnersAccum.totalFornecedores}</p>
                    <p className="text-xs text-slate-400">CNPJs únicos</p>
                  </div>
                  <div className="p-4 bg-slate-50 rounded-lg">
                    <p className="text-sm text-slate-600">Contratos Únicos</p>
                    <p className="text-2xl font-bold">{winnersAccum.contratosComFornecedor}</p>
                    <p className="text-xs text-slate-400">{winnersAccum.tempoAnaliseMs ? `${(winnersAccum.tempoAnaliseMs / 1000).toFixed(1)}s` : "-"}</p>
                  </div>
                </div>

                <p className="text-xs text-green-700 bg-green-50 border border-green-200 rounded px-3 py-2">✅ {winnersAccum.fonte} — Contratos com fornecedor e valor definidos</p>
                {winnersAccum.observacao && <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2">ℹ️ {winnersAccum.observacao}</p>}

                {winnersAccum.insights.length > 0 && (
                  <div>
                    <h3 className="font-semibold mb-2">Insights</h3>
                    <ul className="space-y-1">{winnersAccum.insights.map((r, i) => <li key={i} className="text-sm text-slate-700 flex gap-2"><span>•</span> {r}</li>)}</ul>
                  </div>
                )}

                <div>
                  <div className="mb-3 p-3 bg-slate-50 border rounded-lg">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs text-slate-600 font-medium">Cobertura do Cache</span>
                      <span className="text-xs font-bold text-slate-700">
                        {winnersAccum.coberturaPct ?? 0}%
                        <span className="font-normal text-slate-400 ml-1">({winnersAccum.totalContratosCobertura ?? 0}/{winnersAccum.totalContratosAnalisados} contratos)</span>
                      </span>
                    </div>
                    <div className="w-full bg-slate-200 rounded-full h-1.5 mb-2">
                      <div className={`h-1.5 rounded-full transition-all ${(winnersAccum.coberturaPct ?? 0) === 100 ? "bg-green-500" : (winnersAccum.coberturaPct ?? 0) >= 60 ? "bg-amber-400" : "bg-red-400"}`} style={{ width: `${winnersAccum.coberturaPct ?? 0}%` }} />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-slate-400">{winnersAccum.cacheHits ?? 0} do cache · {winnersAccum.cacheMiss ?? 0} novos buscados</span>
                      {(winnersAccum.coberturaPct ?? 100) < 100 && (
                        <button
                          onClick={async () => {
                            setDeepScanLoading(true); setDeepScanMsg(null);
                            try {
                              const r = await fetch("/api/competitors/deep-scan", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ termo: competitorAppliedFilters?.termo, uf: competitorAppliedFilters?.uf, dataInicio: competitorAppliedFilters?.dataInicio, dataFim: competitorAppliedFilters?.dataFim }),
                              });
                              const d = await r.json();
                              setDeepScanMsg(d.mensagem ?? d.error ?? "Concluído");
                              if (!d.error) setCompetidorSearchTrigger((p) => p + 1);
                            } catch { setDeepScanMsg("Erro ao executar scan"); }
                            finally { setDeepScanLoading(false); }
                          }}
                          disabled={deepScanLoading}
                          className="text-xs px-3 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50 flex items-center gap-1"
                        >
                          {deepScanLoading ? <><span className="animate-spin">⟳</span> Escaneando...</> : <>🔍 Scan Completo</>}
                        </button>
                      )}
                    </div>
                    {deepScanMsg && <p className={`mt-1 text-xs px-2 py-1 rounded ${deepScanMsg.includes("Erro") ? "bg-red-50 text-red-700" : "bg-green-50 text-green-700"}`}>{deepScanMsg}</p>}
                  </div>

                  <div className="flex items-center justify-between mb-2">
                    <h3 className="font-semibold text-sm">
                      🏆 Fornecedores Vencedores
                      <span className="ml-2 text-xs font-normal text-slate-500">{winnersAccum.fornecedores.length} fornecedores · {winnersAccum.contratosComFornecedor} contratos</span>
                    </h3>
                  </div>

                  <div className="border rounded-lg overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-100 text-slate-600">
                        <tr>
                          <th className="text-left px-2 py-2 w-6">#</th>
                          <th className="text-left px-2 py-2">Fornecedor</th>
                          <th className="text-right px-2 py-2 whitespace-nowrap">Vitórias</th>
                          <th className="text-right px-2 py-2 whitespace-nowrap">Valor Total</th>
                          <th className="text-right px-2 py-2 whitespace-nowrap">Ticket Médio</th>
                          <th className="text-right px-2 py-2 whitespace-nowrap">Menor</th>
                          <th className="text-right px-2 py-2 whitespace-nowrap">Maior</th>
                          <th className="text-center px-2 py-2">UFs</th>
                          <th className="text-center px-2 py-2">Órgãos</th>
                          <th className="text-right px-2 py-2 whitespace-nowrap">Últ. Vitória</th>
                          <th className="text-center px-2 py-2"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {winnersAccum.fornecedores.map((f, idx) => (
                          <>
                            <tr
                              key={f.cnpj}
                              className={`border-t border-slate-100 hover:bg-blue-50 cursor-pointer transition-colors ${fornecedorExpandido === f.cnpj ? "bg-blue-50" : idx % 2 === 0 ? "bg-white" : "bg-slate-50/50"}`}
                              onClick={() => setFornecedorExpandido(fornecedorExpandido === f.cnpj ? null : f.cnpj)}
                            >
                              <td className="px-2 py-1.5 text-slate-400 font-mono">{idx + 1}</td>
                              <td className="px-2 py-1.5">
                                <p className="font-medium text-slate-800 leading-tight">{f.razaoSocial}</p>
                                <p className="text-[10px] text-slate-400 font-mono">{formatCnpj(f.cnpj)}</p>
                              </td>
                              <td className="px-2 py-1.5 text-right">
                                <span className={`font-bold ${f.atividadeRecente ? "text-green-700" : "text-slate-700"}`}>{f.totalVitorias}</span>
                                {f.atividadeRecente && <span className="ml-1 text-[9px] text-green-600">●</span>}
                              </td>
                              <td className="px-2 py-1.5 text-right font-semibold text-slate-800 whitespace-nowrap">{fmtCurrency(f.valorTotal)}</td>
                              <td className="px-2 py-1.5 text-right text-slate-600 whitespace-nowrap">{fmtCurrency(f.valorMedio)}</td>
                              <td className="px-2 py-1.5 text-right text-slate-500 whitespace-nowrap">{fmtCurrency(f.menorValor)}</td>
                              <td className="px-2 py-1.5 text-right text-slate-500 whitespace-nowrap">{fmtCurrency(f.maiorValor)}</td>
                              <td className="px-2 py-1.5 text-center"><span title={f.ufs.join(", ")} className="text-slate-600">{f.ufsCount}</span></td>
                              <td className="px-2 py-1.5 text-center text-slate-600">{f.orgaosCount ?? f.orgaos.length}</td>
                              <td className="px-2 py-1.5 text-right text-slate-500 whitespace-nowrap">
                                {f.ultimaVitoria ? new Date(f.ultimaVitoria + "T12:00:00").toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "-"}
                              </td>
                              <td className="px-2 py-1.5 text-center text-blue-500">{fornecedorExpandido === f.cnpj ? "▲" : "▼"}</td>
                            </tr>
                            {fornecedorExpandido === f.cnpj && (
                              <tr key={`${f.cnpj}-lic`} className="bg-blue-50/70">
                                <td colSpan={11} className="px-3 py-2">
                                  <p className="text-[10px] font-semibold text-slate-500 mb-1 uppercase tracking-wide">
                                    {f.licitacoes.length} licitação(ões) ganhas — UFs: {f.ufs.join(", ")}
                                  </p>
                                  <table className="w-full text-[11px] border-collapse">
                                    <thead>
                                      <tr className="text-slate-500 border-b border-blue-200">
                                        <th className="text-left py-1 pr-2">Órgão</th>
                                        <th className="text-left py-1 pr-2">Objeto</th>
                                        <th className="text-left py-1 pr-2">Modalidade</th>
                                        <th className="text-right py-1 pr-2">Valor</th>
                                        <th className="text-center py-1 pr-2">UF</th>
                                        <th className="text-right py-1 pr-2">Data</th>
                                        <th className="text-right py-1">Nº Controle</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {f.licitacoes.map((lic, li) => (
                                        <tr key={li} className={`border-b border-blue-100 ${li % 2 === 0 ? "" : "bg-white/40"}`}>
                                          <td className="py-1 pr-2 text-slate-700 max-w-[160px] truncate" title={lic.orgao}>{lic.orgao || "—"}</td>
                                          <td className="py-1 pr-2 text-slate-600 max-w-[220px]" title={lic.objeto}><span className="line-clamp-2">{lic.objeto || "—"}</span></td>
                                          <td className="py-1 pr-2 text-slate-500 whitespace-nowrap">{lic.modalidade || "—"}</td>
                                          <td className="py-1 pr-2 text-right font-semibold text-green-700 whitespace-nowrap">{fmtCurrency(lic.valor)}</td>
                                          <td className="py-1 pr-2 text-center font-mono text-slate-600">{lic.uf}</td>
                                          <td className="py-1 pr-2 text-right text-slate-500 whitespace-nowrap">
                                            {lic.data ? new Date(lic.data + "T12:00:00").toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—"}
                                          </td>
                                          <td className="py-1 text-right font-mono text-[10px] text-slate-400">{lic.numeroControle}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                  {f.produtos.length > 0 && (
                                    <p className="mt-2 text-[10px] text-slate-500">
                                      <span className="font-semibold">Produtos/Serviços:</span> {Array.from(new Set(f.produtos)).slice(0, 10).join(" · ")}
                                    </p>
                                  )}
                                  {f.cnpj?.length === 14 && (
                                    <div className="mt-3">
                                      <a
                                        href={`/inteligencia-mercado?tab=raiox&cnpj=${f.cnpj}`}
                                        className="inline-flex items-center gap-1.5 text-[10px] font-medium text-blue-600 hover:underline bg-white border border-blue-100 px-2.5 py-1 rounded-md"
                                      >
                                        <Microscope className="w-3 h-3" />
                                        Analisar concorrente no Raio-X
                                      </a>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            )}
                          </>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {modoCompetidor === "demanda" && (
          <>
            {loadingCompetitors && <p className="text-sm text-slate-500">Analisando mercado...</p>}
            {competitorData && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-4 bg-slate-50 rounded-lg">
                    <p className="text-sm text-slate-600">Publicações Encontradas</p>
                    <p className="text-2xl font-bold">{competitorData.totalLicitacoes}</p>
                    <p className="text-xs text-slate-400">{competitorData.periodo ?? "-"}</p>
                  </div>
                  <div className="p-4 bg-slate-50 rounded-lg">
                    <p className="text-sm text-slate-600">Órgãos Demandantes</p>
                    <p className="text-2xl font-bold">{competitorData.totalOrgaos}</p>
                  </div>
                  <div className="p-4 bg-slate-50 rounded-lg">
                    <p className="text-sm text-slate-600">Análise</p>
                    <p className="text-sm font-medium">{competitorData.tempoAnaliseMs ? `${(competitorData.tempoAnaliseMs / 1000).toFixed(1)}s` : "-"}</p>
                  </div>
                </div>
                {competitorData.observacao && <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded px-3 py-2">ℹ️ {competitorData.observacao}</p>}
                {competitorData.recomendacoes.length > 0 && (
                  <div>
                    <h3 className="font-semibold mb-2">Insights</h3>
                    <ul className="space-y-1">{competitorData.recomendacoes.map((r, i) => <li key={i} className="text-sm text-slate-700 flex gap-2"><span>•</span> {r}</li>)}</ul>
                  </div>
                )}
                <div>
                  <h3 className="font-semibold mb-3">Top Órgãos por Demanda</h3>
                  {competitorData.orgaos.slice(0, 5).map((c) => (
                    <div key={c.cnpj} className="p-3 border rounded-lg mb-2 hover:bg-slate-50 transition-colors">
                      <div className="flex justify-between items-start mb-2">
                        <div>
                          <p className="font-medium text-sm">{c.razaoSocial}</p>
                          <p className="text-xs text-slate-500">{formatCnpj(c.cnpj)}</p>
                        </div>
                        <div className="text-right">
                          <Badge variant={c.atividadeRecente ? "default" : "secondary"}>{c.totalCompras} publicações</Badge>
                          {c.atividadeRecente && <span className="text-xs text-green-600 ml-1">●</span>}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs text-slate-600">
                        <div><p className="text-[10px] text-slate-500">Valor Médio</p>{fmtCurrency(c.valorMedioEstimado)}</div>
                        <div><p className="text-[10px] text-slate-500">Estados</p>{c.ufsCount} UF(s)</div>
                        <div><p className="text-[10px] text-slate-500">Última Publicação</p>{c.ultimaPublicacao ? new Date(c.ultimaPublicacao + "T12:00:00").toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "-"}</div>
                        <div><p className="text-[10px] text-slate-500">Valor Total</p>{fmtCurrency(c.valorTotalEstimado)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

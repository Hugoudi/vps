"use client";

import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { BarChart2, Search, Loader2 } from "lucide-react";
import { fmtCurrency, UFS } from "./utils";
import type { BenchmarkData } from "./types";

function CalculadoraMargem({ precoMercado }: { precoMercado: number | null }) {
  const [custo, setCusto] = useState("");
  const [frete, setFrete] = useState("5");
  const preco = precoMercado;
  const custoNum = parseFloat(custo.replace(",", ".")) || 0;
  const freteNum = parseFloat(frete) || 0;
  const custoTotal = custoNum * (1 + freteNum / 100);
  const margem = preco && custoTotal > 0 ? ((preco - custoTotal) / preco) * 100 : null;

  return (
    <div className="border rounded-lg p-4 bg-slate-50 space-y-3">
      <h3 className="font-semibold text-sm">🧮 Calculadora de Margem</h3>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="text-xs text-slate-500 mb-1 block">Custo unitário (R$)</label>
          <Input placeholder="0,00" value={custo} onChange={(e) => setCusto(e.target.value)} className="text-sm" />
        </div>
        <div>
          <label className="text-xs text-slate-500 mb-1 block">Frete estimado (%)</label>
          <Input placeholder="5" value={frete} onChange={(e) => setFrete(e.target.value)} className="text-sm" />
        </div>
        <div>
          <label className="text-xs text-slate-500 mb-1 block">Preço de mercado (PNCP)</label>
          <p className="text-lg font-bold text-blue-700 pt-1">{preco ? fmtCurrency(preco) : "—"}</p>
        </div>
      </div>
      {margem !== null && (
        <div className={`rounded p-3 text-sm ${margem >= 20 ? "bg-green-50 text-green-700" : margem >= 10 ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700"}`}>
          <p>Custo total (c/ frete): <strong>{fmtCurrency(custoTotal)}</strong></p>
          <p>Margem estimada: <strong>{margem.toFixed(1)}%</strong></p>
          <p className="text-xs mt-1 opacity-70">
            {margem >= 20 ? "✅ Margem saudável para licitação" : margem >= 10 ? "⚠️ Margem apertada — verifique impostos" : "❌ Margem muito baixa — risco de prejuízo"}
          </p>
        </div>
      )}
    </div>
  );
}

export function TabBenchmark() {
  const anoAtual = new Date().getFullYear();
  const [benchmarkTermo, setBenchmarkTermo] = useState("");
  const [benchmarkUf, setBenchmarkUf] = useState("");
  const [benchmarkAno, setBenchmarkAno] = useState(String(anoAtual));
  const [benchmarkTrigger, setBenchmarkTrigger] = useState(0);
  const [benchmarkAppliedFilters, setBenchmarkAppliedFilters] = useState<{ termo: string; uf: string; ano: string } | null>(null);
  const [benchmarkLoading, setBenchmarkLoading] = useState(false);
  const [benchmarkError, setBenchmarkError] = useState<string | null>(null);
  const [benchmarkData, setBenchmarkData] = useState<BenchmarkData | null>(null);
  const [benchmarkSort, setBenchmarkSort] = useState<{ campo: string; direcao: "asc" | "desc" }>({ campo: "ocorrencias", direcao: "desc" });

  useEffect(() => {
    if (!benchmarkAppliedFilters || benchmarkTrigger === 0) return;
    if (benchmarkAppliedFilters.termo.length < 2) return;
    let cancelled = false;
    const run = async () => {
      setBenchmarkLoading(true);
      setBenchmarkError(null);
      setBenchmarkData(null);
      try {
        const ano = parseInt(benchmarkAppliedFilters.ano, 10);
        const url = `/api/competitors/benchmark?termo=${encodeURIComponent(benchmarkAppliedFilters.termo)}&uf=${encodeURIComponent(benchmarkAppliedFilters.uf)}&dataInicio=${ano}-01-01&dataFim=${ano}-12-31&maxItens=1000&maxContratos=200`;
        const res = await fetch(url);
        const data: BenchmarkData = await res.json();
        if (!cancelled) {
          if (data.error) setBenchmarkError(data.error);
          else setBenchmarkData(data);
          setBenchmarkLoading(false);
        }
      } catch (e) {
        if (!cancelled) { setBenchmarkError(e instanceof Error ? e.message : "Erro no benchmark"); setBenchmarkLoading(false); }
      }
    };
    run();
    return () => { cancelled = true; };
  }, [benchmarkAppliedFilters, benchmarkTrigger]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <BarChart2 className="w-4 h-4 text-blue-600" />
          Benchmark de Produtos — Preço por Marca/Modelo
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-slate-500">
          Busca itens homologados no PNCP com fornecedor, marca, modelo e valor unitário real.
          Descubra quanto o governo paga por cada produto e quem vende mais barato.
        </p>

        <div className="flex flex-col md:flex-row gap-2">
          <Input
            placeholder="Produto (ex: notebook, impressora, veículo)"
            value={benchmarkTermo}
            onChange={(e) => setBenchmarkTermo(e.target.value)}
            className="flex-1"
          />
          <select value={benchmarkUf} onChange={(e) => setBenchmarkUf(e.target.value)}
            className="px-3 py-2 text-sm border rounded-md bg-white w-full md:w-28">
            <option value="">Todas UFs</option>
            {UFS.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
          </select>
          <select value={benchmarkAno} onChange={(e) => setBenchmarkAno(e.target.value)}
            className="px-3 py-2 text-sm border rounded-md bg-white w-full md:w-24">
            {[2026, 2025, 2024, 2023].map((a) => <option key={a} value={String(a)}>{a}</option>)}
          </select>
          <Button
            onClick={() => { setBenchmarkAppliedFilters({ termo: benchmarkTermo, uf: benchmarkUf, ano: benchmarkAno }); setBenchmarkTrigger((p) => p + 1); }}
            disabled={benchmarkTermo.length < 2}
            className="px-4"
          >
            <Search className="w-4 h-4 mr-2" /> Buscar
          </Button>
        </div>

        {benchmarkLoading && (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            Buscando itens homologados no PNCP...
          </div>
        )}
        {benchmarkError && (
          <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">⚠️ {benchmarkError}</p>
        )}

        {benchmarkData && !benchmarkData.error && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="p-4 bg-blue-50 rounded-lg">
                <p className="text-sm text-slate-600">Itens Homologados</p>
                <p className="text-2xl font-bold text-blue-600">{benchmarkData.itensHomologados}</p>
                <p className="text-xs text-slate-400">{benchmarkData.documentosAnalisados} contratos analisados</p>
              </div>
              <div className="p-4 bg-indigo-50 rounded-lg">
                <p className="text-sm text-slate-600">Variações (Marca/Modelo)</p>
                <p className="text-2xl font-bold text-indigo-600">{benchmarkData.gruposIdentificados}</p>
                <p className="text-xs text-slate-400">grupos distintos</p>
              </div>
              <div className="p-4 bg-emerald-50 rounded-lg">
                <p className="text-sm text-slate-600">Preço Médio Geral</p>
                <p className="text-2xl font-bold text-emerald-600">{fmtCurrency(benchmarkData.precoGeral.medio)}</p>
                <p className="text-xs text-slate-400">unitário</p>
              </div>
              <div className="p-4 bg-amber-50 rounded-lg">
                <p className="text-sm text-slate-600">Faixa de Preço</p>
                <p className="text-lg font-bold text-amber-600">{fmtCurrency(benchmarkData.precoGeral.min)} – {fmtCurrency(benchmarkData.precoGeral.max)}</p>
                <p className="text-xs text-slate-400">unitário</p>
              </div>
            </div>

            {benchmarkData.insights.length > 0 && (
              <div className="p-3 bg-slate-50 rounded-lg">
                <h3 className="font-semibold mb-2 text-sm">Insights</h3>
                <ul className="space-y-1">
                  {benchmarkData.insights.map((r, i) => (
                    <li key={i} className="text-sm text-slate-700 flex gap-2"><span>•</span> {r}</li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <h3 className="font-semibold mb-3">
                🔬 Variações por Marca/Modelo
                <span className="text-sm font-normal text-slate-500 ml-2">({benchmarkData.agregados.length} encontradas)</span>
              </h3>
              {(() => {
                const sorted = [...benchmarkData.agregados].sort((a, b) => {
                  const { campo, direcao } = benchmarkSort;
                  const mult = direcao === "asc" ? 1 : -1;
                  let va: number | string, vb: number | string;
                  switch (campo) {
                    case "marca": va = `${a.marca || ""} ${a.modelo || ""}`; vb = `${b.marca || ""} ${b.modelo || ""}`; break;
                    case "ocorrencias": va = a.ocorrencias; vb = b.ocorrencias; break;
                    case "precoMedio": va = a.precoMedio; vb = b.precoMedio; break;
                    case "precoMediana": va = a.precoMediana; vb = b.precoMediana; break;
                    case "precoMin": va = a.precoMin; vb = b.precoMin; break;
                    case "precoMax": va = a.precoMax; vb = b.precoMax; break;
                    case "quantidadeTotal": va = a.quantidadeTotal; vb = b.quantidadeTotal; break;
                    default: return 0;
                  }
                  if (typeof va === "string" && typeof vb === "string") return va.localeCompare(vb) * mult;
                  return (va < vb ? -1 : va > vb ? 1 : 0) * mult;
                });
                const toggle = (campo: string) =>
                  setBenchmarkSort((prev) => ({ campo, direcao: prev.campo === campo && prev.direcao === "desc" ? "asc" : "desc" }));
                const th = (campo: string, label: string) => (
                  <th onClick={() => toggle(campo)} className="text-left text-xs font-semibold text-slate-700 px-3 py-2 cursor-pointer hover:bg-slate-100 select-none whitespace-nowrap">
                    {label} {benchmarkSort.campo === campo ? (benchmarkSort.direcao === "desc" ? "▼" : "▲") : ""}
                  </th>
                );
                return (
                  <div className="overflow-x-auto border rounded-lg">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 border-b">
                        <tr>
                          <th className="text-left text-xs font-semibold text-slate-700 px-3 py-2 whitespace-nowrap">Descrição</th>
                          {th("marca", "Marca/Modelo")}
                          {th("ocorrencias", "Ocorr.")}
                          <th className="text-left text-xs font-semibold text-slate-700 px-3 py-2 whitespace-nowrap" colSpan={3}>Valores Homologados (Real)</th>
                          <th className="text-left text-xs font-semibold text-slate-700 px-3 py-2 whitespace-nowrap" colSpan={2}>Faixa de Preço</th>
                          {th("quantidadeTotal", "Qtd")}
                          <th className="text-left text-xs font-semibold text-slate-700 px-3 py-2 whitespace-nowrap">Fornecedores</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {sorted.map((g, idx) => (
                          <tr key={idx} className="hover:bg-slate-50">
                            <td className="px-3 py-2">
                              <p className="text-sm text-slate-800 max-w-[280px] leading-snug">{g.descricaoLimpo}</p>
                            </td>
                            <td className="px-3 py-2">
                              <p className="font-medium text-sm text-blue-700">{g.marca || "—"}</p>
                              {g.modelo && <p className="text-xs text-slate-500">{g.modelo}</p>}
                            </td>
                            <td className="px-3 py-2 text-center">
                              <Badge variant="default">{g.ocorrencias}x</Badge>
                            </td>
                            <td className="px-3 py-2 font-bold text-emerald-700 bg-emerald-50/30">{fmtCurrency(g.precoMedio)}</td>
                            <td className="px-3 py-2 text-slate-600">{fmtCurrency(g.precoMediana)}</td>
                            <td className="px-3 py-2 text-slate-600 text-[10px]">mín {fmtCurrency(g.precoMin)}<br />máx {fmtCurrency(g.precoMax)}</td>
                            <td className="px-3 py-2 text-slate-600">{fmtCurrency(g.precoMin)}</td>
                            <td className="px-3 py-2 text-slate-600">{fmtCurrency(g.precoMax)}</td>
                            <td className="px-3 py-2 text-slate-600">{g.quantidadeTotal.toLocaleString("pt-BR")}</td>
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap gap-1">
                                {g.fornecedores.slice(0, 3).map((f, fi) => (
                                  <span key={fi} className="text-[10px] bg-slate-100 px-1.5 py-0.5 rounded whitespace-nowrap" title={f.nome}>
                                    {f.nome.substring(0, 15)}{f.nome.length > 15 ? "..." : ""}
                                  </span>
                                ))}
                                {g.fornecedores.length > 3 && <span className="text-[10px] text-slate-400">+{g.fornecedores.length - 3}</span>}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </div>

            <p className="text-[10px] text-slate-400 text-right">
              {(benchmarkData.tempoAnaliseMs / 1000).toFixed(1)}s · {benchmarkData.fonteDescricao}
            </p>
          </div>
        )}

        <CalculadoraMargem precoMercado={benchmarkData?.precoGeral?.medio ?? null} />
      </CardContent>
    </Card>
  );
}

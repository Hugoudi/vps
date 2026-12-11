"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, ChevronDown, ChevronUp, ExternalLink, Award, Building2, Hash, Calendar, Microscope, ArrowUp, ArrowDown } from "lucide-react";
import { fmtCurrency, UFS } from "./utils";
import type { RegionData } from "./types";

export function TabRegion() {
  const [produtoSearch, setProdutoSearch] = useState("");
  const [ufRegionFilter, setUfRegionFilter] = useState("");
  const [anoFilter, setAnoFilter] = useState("");
  const [regionVersion, setRegionVersion] = useState(0);
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const handleSort = (col: string) => {
    if (sortCol === col) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortCol(col);
      setSortDir("asc");
    }
  };

  const params = new URLSearchParams({ produto: produtoSearch, uf: ufRegionFilter, ano: anoFilter });
  const { data: regionData, isFetching: loadingRegion } = useQuery<RegionData>({
    queryKey: ["by-region", produtoSearch, ufRegionFilter, anoFilter, regionVersion],
    queryFn: () => fetch(`/api/market-price/by-region?${params}`).then((r) => r.json()),
    enabled: produtoSearch.length >= 3 && regionVersion > 0,
    staleTime: 10 * 60_000,
  });

  const sortedItems = regionData?.itens ? [...regionData.itens].sort((a, b) => {
    if (!sortCol) return 0;
    let valA: any, valB: any;
    switch (sortCol) {
      case "produto": valA = a.descricao; valB = b.descricao; break;
      case "marca": valA = a.marca || ""; valB = b.marca || ""; break;
      case "modelo": valA = a.modelo || ""; valB = b.modelo || ""; break;
      case "valor": valA = a.valor || 0; valB = b.valor || 0; break;
      case "uf": valA = a.uf; valB = b.uf; break;
      case "orgao": valA = a.orgao; valB = b.orgao; break;
      case "data": valA = a.dataPublicacao || ""; valB = b.dataPublicacao || ""; break;
      default: return 0;
    }
    if (typeof valA === "string") valA = valA.toLowerCase();
    if (typeof valB === "string") valB = valB.toLowerCase();
    if (valA < valB) return sortDir === "asc" ? -1 : 1;
    if (valA > valB) return sortDir === "asc" ? 1 : -1;
    return 0;
  }) : regionData?.itens;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Heatmap de Preços por Região</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-col md:flex-row gap-2">
          <Input
            placeholder="Ex: computador portátil, cadeira ergonômica, ar condicionado"
            value={produtoSearch}
            onChange={(e) => setProdutoSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && produtoSearch.length >= 3 && setRegionVersion((v) => v + 1)}
            className="flex-1"
          />
          <select
            value={ufRegionFilter}
            onChange={(e) => setUfRegionFilter(e.target.value)}
            className="px-3 py-2 text-sm border rounded-md bg-white w-full md:w-28"
          >
            <option value="">Todas UFs</option>
            {UFS.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
          </select>
          <select
            value={anoFilter}
            onChange={(e) => setAnoFilter(e.target.value)}
            className="px-3 py-2 text-sm border rounded-md bg-white w-full md:w-24"
          >
            <option value="">Todos anos</option>
            {[2026, 2025, 2024, 2023].map((a) => <option key={a} value={String(a)}>{a}</option>)}
          </select>
          <Button
            onClick={() => produtoSearch.length >= 3 && setRegionVersion((v) => v + 1)}
            disabled={produtoSearch.length < 3}
          >
            Buscar
          </Button>
        </div>

        {loadingRegion && <p className="text-sm text-slate-500">Buscando preços no PNCP...</p>}

        {regionData?.semTermo && (
          <div className="flex items-center gap-2 p-4 bg-slate-50 border border-dashed border-slate-300 rounded-lg text-sm text-slate-500">
            <Search className="w-4 h-4 shrink-0" />
            Digite o nome do produto acima para ver preços unitários reais por UF (ex: notebook, cadeira, cimento)
          </div>
        )}

        {regionData && !regionData.semTermo && regionData.regioes.length === 0 && !loadingRegion && (
          <p className="text-sm text-slate-500">Nenhum item encontrado para "{regionData.produto}" nos contratos do PNCP.</p>
        )}

        {regionData && regionData.regioes.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-600">
                Resultados para <strong>"{regionData.produto}"</strong> — valores reais de contratos homologados
              </p>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-center">
                <p className="text-[10px] text-slate-500 uppercase tracking-wide">Contratos</p>
                <p className="text-2xl font-bold text-slate-800">{regionData.totalContratos}</p>
              </div>
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-center">
                <p className="text-[10px] text-blue-600 uppercase tracking-wide">Valor médio</p>
                <p className="text-lg font-bold text-blue-700">{fmtCurrency(regionData.valorMedio)}</p>
              </div>
              <div className="p-3 bg-green-50 border border-green-200 rounded-lg text-center">
                <p className="text-[10px] text-green-600 uppercase tracking-wide">Menor valor</p>
                <p className="text-lg font-bold text-green-700">{fmtCurrency(regionData.valorMin)}</p>
              </div>
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-center">
                <p className="text-[10px] text-red-600 uppercase tracking-wide">Maior valor</p>
                <p className="text-lg font-bold text-red-700">{fmtCurrency(regionData.valorMax)}</p>
              </div>
            </div>

            {regionData.marcas && regionData.marcas.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {regionData.marcas.map((m, i) => (
                  <span key={i} className="inline-flex items-center gap-1 text-xs bg-slate-100 border border-slate-200 text-slate-700 px-2.5 py-1 rounded-full">
                    <span className="font-semibold">{m.marca}</span>
                    <span className="text-slate-400">{m.count}x</span>
                    <span className="text-blue-600 font-medium">{fmtCurrency(m.precoMedio)}</span>
                  </span>
                ))}
              </div>
            )}

            {regionData.itens && regionData.itens.length > 0 && (
              <div className="rounded-lg border overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase">
                    <tr>
                      <th className="px-3 py-2 text-left w-5"></th>
                      {[
                        { key: "produto", label: "Produto", align: "text-left" },
                        { key: "marca", label: "Marca", align: "text-left" },
                        { key: "modelo", label: "Modelo", align: "text-left" },
                        { key: "valor", label: "Valor", align: "text-right" },
                        { key: "uf", label: "UF", align: "text-center" },
                        { key: "orgao", label: "Órgão", align: "text-left" },
                        { key: "data", label: "Data", align: "text-center" },
                      ].map((col) => (
                        <th
                          key={col.key}
                          className={`px-3 py-2 ${col.align} cursor-pointer hover:text-slate-700 select-none`}
                          onClick={() => handleSort(col.key)}
                        >
                          <span className="inline-flex items-center gap-1">
                            {col.label}
                            {sortCol === col.key && (
                              sortDir === "asc" ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />
                            )}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {(sortedItems || regionData.itens).map((item, i) => {
                      const isOpen = expandedIdx === i;
                      return (
                        <>
                          <tr
                            key={i}
                            className="hover:bg-slate-50 cursor-pointer transition-colors"
                            onClick={() => setExpandedIdx(isOpen ? null : i)}
                          >
                            <td className="px-2 py-2 text-slate-400">
                              {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            </td>
                            <td className="px-3 py-2 text-slate-700 font-medium truncate max-w-[160px]">
                              {item.descricao.slice(0, 50)}{item.descricao.length > 50 ? "…" : ""}
                            </td>
                            <td className="px-3 py-2">
                              {item.marca ? (
                                <span className="inline-block bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded text-[10px] font-semibold">
                                  {item.marca}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-slate-600 truncate max-w-[120px]">
                              {item.modelo || <span className="text-slate-400">—</span>}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <span className="font-bold text-blue-700">{fmtCurrency(item.valor)}</span>
                              {item.valorHomologado
                                ? <span className="ml-1 inline-block bg-green-100 text-green-700 px-1 rounded text-[9px]">H</span>
                                : <span className="ml-1 inline-block bg-amber-100 text-amber-700 px-1 rounded text-[9px]">E</span>}
                            </td>
                            <td className="px-3 py-2 text-center font-semibold text-slate-700">{item.uf}</td>
                            <td className="px-3 py-2 text-slate-600 truncate max-w-[180px]">{item.orgao}</td>
                            <td className="px-3 py-2 text-center text-slate-500 whitespace-nowrap">{item.dataPublicacao || "—"}</td>
                          </tr>

                          {isOpen && (
                            <tr>
                              <td colSpan={8} className="px-4 py-4 bg-slate-50/80 border-b">
                                <div className="grid md:grid-cols-2 gap-4">
                                  {/* Produto */}
                                  <div className="space-y-2">
                                    <h4 className="text-[10px] font-bold uppercase tracking-wide text-slate-400 flex items-center gap-1">
                                      <Search className="w-3 h-3" /> Descrição completa
                                    </h4>
                                    <p className="text-sm text-slate-800 leading-relaxed">{item.descricao}</p>

                                    <div className="flex flex-wrap gap-2 mt-2">
                                      {item.marca && (
                                        <span className="inline-flex items-center gap-1 text-[10px] bg-blue-50 border border-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-semibold">
                                          Marca: {item.marca}
                                        </span>
                                      )}
                                      {item.modelo && (
                                        <span className="inline-flex items-center gap-1 text-[10px] bg-indigo-50 border border-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full font-semibold">
                                          Modelo: {item.modelo}
                                        </span>
                                      )}
                                      {item.quantidade && (
                                        <span className="inline-flex items-center gap-1 text-[10px] bg-slate-100 border border-slate-200 text-slate-600 px-2 py-0.5 rounded-full">
                                          {item.quantidade} {item.unidade || "UN"}
                                        </span>
                                      )}
                                    </div>

                                    {item.specs && Object.keys(item.specs).length > 0 && (
                                      <div className="flex flex-wrap gap-2 mt-1">
                                        {Object.entries(item.specs).map(([k, v]) => (
                                          <span key={k} className="text-[10px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded border border-slate-200">
                                            {k}: {v}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </div>

                                  {/* Valores + Licitação + Vencedor */}
                                  <div className="space-y-3">
                                    {/* Valores */}
                                    <div className="rounded-lg bg-white border border-slate-200 p-3">
                                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-2">Valores</p>
                                      <div className="grid grid-cols-2 gap-2 text-xs">
                                        <div>
                                          <span className="text-slate-400 text-[10px]">Unitário</span>
                                          <p className="font-bold text-blue-700">{fmtCurrency(item.valor)}</p>
                                        </div>
                                        {item.valorTotal && (
                                          <div>
                                            <span className="text-slate-400 text-[10px]">Total</span>
                                            <p className="font-bold text-slate-700">{fmtCurrency(item.valorTotal)}</p>
                                          </div>
                                        )}
                                        {item.valorEdital && (
                                          <div>
                                            <span className="text-slate-400 text-[10px]">Valor edital</span>
                                            <p className="font-bold text-slate-700">{fmtCurrency(item.valorEdital)}</p>
                                          </div>
                                        )}
                                      </div>
                                    </div>

                                    {/* Licitação */}
                                    <div className="rounded-lg bg-white border border-slate-200 p-3">
                                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-2 flex items-center gap-1">
                                        <Building2 className="w-3 h-3" /> Licitação
                                      </p>
                                      <div className="space-y-1 text-xs">
                                        <p className="text-slate-700 font-medium">{item.orgao}</p>
                                        <div className="flex items-center gap-3 text-slate-500">
                                          {item.numeroEdital && (
                                            <span className="inline-flex items-center gap-1">
                                              <Hash className="w-3 h-3" />
                                              Edital {item.numeroEdital}
                                            </span>
                                          )}
                                          {item.dataPublicacao && (
                                            <span className="inline-flex items-center gap-1">
                                              <Calendar className="w-3 h-3" />
                                              {item.dataPublicacao}
                                            </span>
                                          )}
                                        </div>
                                        {item.pncpUrl && (
                                          <a
                                            href={item.pncpUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-blue-600 hover:underline mt-1"
                                            onClick={(e) => e.stopPropagation()}
                                          >
                                            <ExternalLink className="w-3 h-3" />
                                            Ver no PNCP
                                          </a>
                                        )}
                                      </div>
                                    </div>

                                    {/* Vencedor */}
                                    {item.vencedorNome && (
                                      <div className="rounded-lg bg-green-50 border border-green-100 p-3">
                                        <p className="text-[10px] font-bold uppercase tracking-wide text-green-700 mb-1 flex items-center gap-1">
                                          <Award className="w-3 h-3" /> Vencedor
                                        </p>
                                        <p className="text-sm font-bold text-slate-800">{item.vencedorNome}</p>
                                        {item.vencedorCnpj && (
                                          <p className="text-[10px] text-slate-500 font-mono mt-0.5">
                                            CNPJ: {item.vencedorCnpj.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5")}
                                          </p>
                                        )}
                                        {item.vencedorCnpj && (
                                          <a
                                            href={`/inteligencia-mercado?tab=raiox&cnpj=${item.vencedorCnpj}`}
                                            className="inline-flex items-center gap-1 text-[10px] text-blue-600 hover:underline mt-1.5 font-medium"
                                            onClick={(e) => e.stopPropagation()}
                                          >
                                            <Microscope className="w-3 h-3" />
                                            Analisar concorrente no Raio-X
                                          </a>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <p className="text-[10px] text-slate-400 text-right">
              Fonte: PNCP — {regionData.totalEncontrados?.toLocaleString("pt-BR") ?? "?"} atas homologadas encontradas · {regionData.totalItens} itens com preço homologado
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

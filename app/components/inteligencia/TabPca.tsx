"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { TrendingUp, Search, Loader2, ChevronUp, ChevronDown } from "lucide-react";
import { fmtCurrency, formatCnpj, UFS } from "./utils";
import type { PcaMatch } from "./types";

export function TabPca() {
  const [pcaUf, setPcaUf] = useState("");
  const [pcaTermo, setPcaTermo] = useState("");
  const [pcaScanning, setPcaScanning] = useState(false);
  const [pcaScanMsg, setPcaScanMsg] = useState<string | null>(null);
  const [pcaScanResults, setPcaScanResults] = useState<PcaMatch[] | null>(null);
  const [pcaOrgaoExpandido, setPcaOrgaoExpandido] = useState<string | null>(null);
  const [pcaNichoExpandido, setPcaNichoExpandido] = useState<Record<string, boolean>>({});
  const [pcaHistorico, setPcaHistorico] = useState<Record<string, {
    loading: boolean;
    data?: { total: number; contratos: Array<{
      id: string; numeroControle: string; objeto: string; valor: number; data: string | null;
      fornecedor: string; cnpjFornecedor: string | null; url: string | null; tipo: string | null; segmento: string | null;
    }> } | null;
    error?: string;
  }>>({});

  const handleScan = async () => {
    setPcaScanning(true);
    setPcaScanMsg(null);
    setPcaScanResults(null);
    const allItems: PcaMatch[] = [];
    let cursor: number | null = 0;
    let orgaosCache: any[] | undefined = undefined;
    let totalOrgaosComPca = 0;
    try {
      while (cursor !== null) {
        const r = await fetch("/api/pca/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ uf: pcaUf || undefined, termo: pcaTermo || undefined, cursor, orgaosCache }),
        });
        if (!r.ok) {
          const e: any = await r.json().catch(() => ({}));
          throw new Error(e.error || e.message || `Erro ${r.status}`);
        }
        const d: any = await r.json();
        if (d.message && !d.items) { setPcaScanMsg(d.message); return; }
        if (d.fromCache) {
          allItems.push(...(d.items || []));
          setPcaScanResults([...allItems]);
          setPcaScanMsg(`📦 ${allItems.length} itens do cache (atualizado em ${d.atualizadoEm ? new Date(d.atualizadoEm).toLocaleString("pt-BR") : "?"}) — busca rápida`);
          cursor = null; // finaliza loop
          return;
        }
        allItems.push(...(d.items || []));
        orgaosCache = d.orgaosCache;
        cursor = d.nextCursor ?? null;
        if (d.totalOrgaosComPca) totalOrgaosComPca = d.totalOrgaosComPca;
        const prog = d.progresso;
        const orgLabel = totalOrgaosComPca ? ` de ${totalOrgaosComPca} órgãos c/ PCA` : "";
        setPcaScanMsg(`🔄 ${allItems.length} itens... (${prog?.atual ?? "?"}/${prog?.total ?? "?"}${orgLabel})`);
        setPcaScanResults([...allItems]);
      }
      setPcaScanMsg(`✓ ${allItems.length} itens em ${totalOrgaosComPca || orgaosCache?.length || "?"} órgão(s) com PCA — salvo no banco`);
    } catch (e: any) {
      setPcaScanMsg(`Erro: ${e.message}`);
    } finally {
      setPcaScanning(false);
    }
  };

  async function fetchHistorico(cnpj: string, nicho?: string) {
    setPcaHistorico(prev => ({ ...prev, [cnpj]: { loading: true } }));
    try {
      const url = `/api/pca/historico?cnpj=${encodeURIComponent(cnpj)}${nicho ? `&nicho=${encodeURIComponent(nicho)}` : ""}&limit=15`;
      const r = await fetch(url);
      if (!r.ok) throw new Error(`Erro ${r.status}`);
      const d = await r.json();
      setPcaHistorico(prev => ({ ...prev, [cnpj]: { loading: false, data: d } }));
    } catch (e: any) {
      setPcaHistorico(prev => ({ ...prev, [cnpj]: { loading: false, error: e.message } }));
    }
  }

  function toggleOrgao(cnpj: string) {
    const isExpanding = pcaOrgaoExpandido !== cnpj;
    setPcaOrgaoExpandido(isExpanding ? cnpj : null);
    if (isExpanding && !pcaHistorico[cnpj]?.data) {
      fetchHistorico(cnpj);
    }
  }

  // ── Sub-componente: lista de resultados PCA (evita IIFEs aninhadas) ──
  function PcaResultsList() {
    if (!pcaScanResults) return null;

    const byOrgao = new Map<string, { nome: string; cnpj: string; url: string; items: PcaMatch[] }>();
    pcaScanResults.forEach((m) => {
      if (!byOrgao.has(m.orgaoCnpj)) {
        byOrgao.set(m.orgaoCnpj, {
          nome: m.orgaoNome,
          cnpj: m.orgaoCnpj,
          url: m.pncpOrgaoUrl || `https://pncp.gov.br/app/pca/${m.orgaoCnpj}/${new Date().getFullYear()}`,
          items: [],
        });
      }
      byOrgao.get(m.orgaoCnpj)!.items.push(m);
    });

    return (
      <div className="space-y-2">
        {Array.from(byOrgao.entries()).map(([cnpj, org]) => (
          <PcaOrgaoCard key={cnpj} cnpj={cnpj} org={org} />
        ))}
      </div>
    );
  }

  function PcaOrgaoCard({ cnpj, org }: { cnpj: string; org: { nome: string; cnpj: string; url: string; items: PcaMatch[] } }) {
    const isExpanded = pcaOrgaoExpandido === cnpj;
    const hist = pcaHistorico[cnpj];

    return (
      <div className="rounded-lg border border-slate-200 overflow-hidden">
        <button
          onClick={() => toggleOrgao(cnpj)}
          className="w-full bg-slate-50 px-3 py-2 flex items-center justify-between hover:bg-slate-100 transition-colors text-left"
        >
          <div>
            <p className="text-xs font-semibold text-slate-800">{org.nome}</p>
            <p className="text-[10px] text-slate-500">{formatCnpj(cnpj)} · {org.items.length} item(s)</p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={org.url} target="_blank" rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-[10px] text-blue-600 hover:underline border px-1.5 py-0.5 rounded bg-white"
            >
              Ver PCA
            </a>
            {isExpanded ? <ChevronUp className="w-3 h-3 text-slate-400" /> : <ChevronDown className="w-3 h-3 text-slate-400" />}
          </div>
        </button>

        {isExpanded && (
          <div className="border-t border-slate-200">
            {/* ── Histórico de contratos homologados ── */}
            {hist?.loading && (
              <div className="px-3 py-2 flex items-center gap-2 text-[10px] text-slate-500">
                <Loader2 className="w-3 h-3 animate-spin" /> Buscando histórico de contratos...
              </div>
            )}
            {hist?.error && (
              <div className="px-3 py-2 text-[10px] text-red-600">Erro ao buscar histórico: {hist.error}</div>
            )}
            {hist?.data && hist.data.contratos.length > 0 && (
              <div className="px-3 py-2 bg-amber-50/40 border-b border-amber-100">
                <p className="text-[10px] font-semibold text-amber-800 mb-1">📜 Histórico de contratos homologados ({hist.data.total})</p>
                <div className="space-y-1">
                  {hist.data.contratos.slice(0, 5).map((c) => (
                    <div key={c.id} className="flex items-start justify-between gap-2 text-[10px]">
                      <div className="flex-1 min-w-0">
                        <p className="text-slate-700 truncate" title={c.objeto}>{c.objeto}</p>
                        <p className="text-slate-400">
                          {c.data ? new Date(c.data + "T12:00:00").toLocaleDateString("pt-BR") : "Sem data"} · {c.fornecedor}
                          {c.segmento ? ` · ${c.segmento}` : ""}
                        </p>
                      </div>
                      <span className="text-green-700 font-semibold whitespace-nowrap">{fmtCurrency(c.valor)}</span>
                    </div>
                  ))}
                  {hist.data.contratos.length > 5 && (
                    <p className="text-[10px] text-slate-400 italic">+ {hist.data.contratos.length - 5} mais...</p>
                  )}
                </div>
              </div>
            )}
            {hist?.data && hist.data.contratos.length === 0 && (
              <div className="px-3 py-2 text-[10px] text-slate-400 italic">
                Nenhum contrato homologado encontrado para este órgão nos últimos 2 anos.
              </div>
            )}

            <PcaNichosList org={org} cnpj={cnpj} />
          </div>
        )}
      </div>
    );
  }

  function PcaNichosList({ org, cnpj }: { org: { items: PcaMatch[] }; cnpj: string }) {
    const byNicho = new Map<string, {
      items: PcaMatch[];
      valorTotal: number;
      previsaoMaisProxima: string | null;
      dataDesejadaMaisProxima: string | null;
    }>();

    for (const m of org.items) {
      const key = m.nicho || m.categoriaItem || "Outros";
      const existing = byNicho.get(key);
      if (existing) {
        existing.items.push(m);
        existing.valorTotal += m.valorTotal;
        if (m.previsaoPublicacao && (!existing.previsaoMaisProxima || m.previsaoPublicacao < existing.previsaoMaisProxima)) {
          existing.previsaoMaisProxima = m.previsaoPublicacao;
        }
        if (m.dataDesejada && (!existing.dataDesejadaMaisProxima || m.dataDesejada < existing.dataDesejadaMaisProxima)) {
          existing.dataDesejadaMaisProxima = m.dataDesejada;
        }
      } else {
        byNicho.set(key, {
          items: [m],
          valorTotal: m.valorTotal,
          previsaoMaisProxima: m.previsaoPublicacao ?? null,
          dataDesejadaMaisProxima: m.dataDesejada ?? null,
        });
      }
    }

    const nichos = Array.from(byNicho.entries()).sort((a, b) => b[1].valorTotal - a[1].valorTotal);

    return (
      <div className="px-3 py-2 bg-white space-y-2">
        {nichos.map(([nicho, agg]) => {
          const nichoKey = `${cnpj}--${nicho}`;
          const isNichoOpen = pcaNichoExpandido[nichoKey];
          const previewItems = agg.items.slice(0, 2);
          return (
            <div key={nicho} className="rounded border border-slate-100 bg-slate-50/50">
              <button
                onClick={() => setPcaNichoExpandido(prev => ({ ...prev, [nichoKey]: !prev[nichoKey] }))}
                className="w-full p-2 flex items-start justify-between text-left hover:bg-slate-100/50 transition-colors gap-2"
              >
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded font-medium shrink-0">
                      {nicho}
                    </span>
                    <span className="text-[10px] text-slate-500 shrink-0">{agg.items.length} item(s)</span>
                  </div>
                  <div className="space-y-0.5">
                    {previewItems.map((m) => (
                      <p key={m.id} className="text-[10px] text-slate-600 truncate leading-tight" title={m.descricao}>
                        · {m.descricao || "Sem descrição"}
                      </p>
                    ))}
                    {agg.items.length > 2 && (
                      <p className="text-[10px] text-slate-400 italic">+ {agg.items.length - 2} mais...</p>
                    )}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span className="text-xs text-green-700 font-semibold">{fmtCurrency(agg.valorTotal)}</span>
                  {isNichoOpen ? <ChevronUp className="w-3 h-3 text-slate-400" /> : <ChevronDown className="w-3 h-3 text-slate-400" />}
                </div>
              </button>

              <div className="px-2 pb-2 flex items-center gap-3 flex-wrap text-[10px]">
                {agg.previsaoMaisProxima ? (
                  <span className="text-purple-700 font-medium" title="Estimativa de publicação (baseada no histórico do órgão)">
                    🔮 Estimativa: {new Date(agg.previsaoMaisProxima + "T12:00:00").toLocaleDateString("pt-BR")}
                  </span>
                ) : (
                  <span className="text-slate-400 italic">Sem estimativa de publicação</span>
                )}
                {agg.dataDesejadaMaisProxima && (
                  <span className="text-amber-700" title="Data desejada de contratação no PCA">
                    📅 PCA: {new Date(agg.dataDesejadaMaisProxima + "T12:00:00").toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}
                  </span>
                )}
              </div>

              {isNichoOpen && (
                <div className="border-t border-slate-100 divide-y divide-slate-100">
                  {agg.items.map((m) => (
                    <div key={m.id} className="px-3 py-2 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[10px] text-slate-700 flex-1 leading-snug">{m.descricao || "Sem descrição"}</span>
                        <span className="text-[10px] text-green-700 font-semibold whitespace-nowrap">{fmtCurrency(m.valorTotal)}</span>
                      </div>
                      <div className="flex gap-3 text-[9px] flex-wrap">
                        {m.previsaoPublicacao ? (
                          <span className="text-purple-600 font-medium">
                            🔮 Publicação estimada: {new Date(m.previsaoPublicacao + "T12:00:00").toLocaleDateString("pt-BR")}
                          </span>
                        ) : (
                          <span className="text-slate-400">Sem previsão de publicação</span>
                        )}
                        {m.dataDesejada && (
                          <span className="text-amber-600">
                            📅 PCA: {new Date(m.dataDesejada + "T12:00:00").toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}
                          </span>
                        )}
                        {m.categoriaItem && (
                          <span className="text-slate-400">{m.categoriaItem}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <TrendingUp className="w-4 h-4" />
          Oportunidades no PCA
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex gap-2 mb-4">
          <select
            value={pcaUf}
            onChange={(e) => setPcaUf(e.target.value)}
            className="text-xs border rounded px-2 py-1.5 bg-white text-gray-700 h-8"
          >
            <option value="">Todos os estados</option>
            {UFS.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
          </select>
          <Input
            placeholder="Palavra-chave (ex: notebook, uniforme)"
            value={pcaTermo}
            onChange={(e) => setPcaTermo(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !pcaScanning && (pcaUf || pcaTermo) && handleScan()}
            className="text-xs h-8 flex-1"
          />
          <Button
            size="sm"
            disabled={pcaScanning || (!pcaUf && !pcaTermo)}
            onClick={handleScan}
            className="gap-1 text-xs h-8 px-3"
          >
            {pcaScanning ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
            {pcaScanning ? "Buscando..." : "Buscar"}
          </Button>
        </div>

        {!pcaUf && !pcaTermo && !pcaScanResults && (
          <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-700">
            <p className="font-semibold mb-1">O que é o PCA?</p>
            <p>O Plano de Contratações Anuais mostra o que os órgãos públicos <strong>planejam comprar</strong> antes de publicar a licitação — antecipação estratégica de até 12 meses.</p>
            <p className="mt-1 text-xs text-blue-500">Selecione um estado e/ou informe uma palavra-chave para começar.</p>
          </div>
        )}

        {pcaScanMsg && (
          <p className={`text-xs mb-3 px-2 py-1.5 rounded ${pcaScanMsg.startsWith("Erro") ? "bg-red-50 text-red-700" : pcaScanMsg.includes("cache") ? "bg-blue-50 text-blue-700" : "bg-green-50 text-green-700"}`}>
            {pcaScanMsg}
          </p>
        )}

        {pcaScanResults && pcaScanResults.length > 0 && <PcaResultsList />}
      </CardContent>
    </Card>
  );
}

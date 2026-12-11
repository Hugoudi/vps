"use client";

import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, Calendar, Zap, TrendingUp, AlertTriangle, MapPin, Award } from "lucide-react";
import { UFS } from "./utils";

const MINIMO_MESES = 6;

interface PanoramaData {
  ok: boolean;
  termo: string;
  uf: string | null;
  coberturaDias: number;
  resumo: {
    presente: number;
    futuro: number;
    passado: number;
    descoberto: number;
    totalOportunidades: number;
  };
  presente: {
    count: number;
    licitacoes: Array<{
      numeroCompra: string;
      objeto: string;
      orgao: string;
      uf: string;
      valorEstimado: number;
      dataEncerramento: string;
      link: string;
    }>;
  };
  futuro: {
    count: number;
    valorTotal: number;
    orgaos: Array<{ nome: string; count: number; valor: number }>;
    porUf: Record<string, number>;
    primeirasCompras: Array<any>;
  };
  passado: {
    count: number;
    precoMedio: number | null;
    faixa: { min: number; max: number } | null;
    topVencedores: Array<{ cnpj: string; nome: string; count: number; valorTotal: number }>;
    ufs: Record<string, number>;
    ultimos: Array<any>;
  };
  descoberto: {
    count: number;
    itens: Array<any>;
  };
}

function formatCurrency(v: number | null) {
  if (v == null) return "N/A";
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
}

export function TabPanorama() {
  const [termo, setTermo] = useState("");
  const [uf, setUf] = useState("");
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<PanoramaData | null>(null);
  const [autoCarregado, setAutoCarregado] = useState(false);

  async function buscar(termoOverride?: string, ufOverride?: string) {
    const t = (termoOverride ?? termo).trim();
    const u = ufOverride ?? uf;
    if (!t) return;
    setLoading(true);
    try {
      const res = await fetch("/api/panorama", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ termo: t, uf: u || undefined }),
      });
      const json = await res.json();
      if (json.ok) setData(json);
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  }

  useEffect(() => {
    if (autoCarregado) return;
    setAutoCarregado(true);
    fetch("/api/perfil-mercado")
      .then((r) => r.json())
      .then((perfil) => {
        if (perfil.nicho) {
          setTermo(perfil.nicho);
          if (perfil.uf) setUf(perfil.uf);
          buscar(perfil.nicho, perfil.uf ?? "");
        }
      })
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      {/* Busca */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Search className="w-4 h-4 text-blue-600" />
            Panorama de Mercado
            {loading && <span className="text-xs font-normal text-slate-500 ml-2 animate-pulse">Carregando seu nicho...</span>}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-slate-500">
            Panorama automatico do seu nicho: licitacoes abertas agora, planos de compra futuros,
            precos praticados e oportunidades fracassadas. Dados de {MINIMO_MESES} meses.
          </p>
          <div className="flex flex-wrap gap-2">
            <Input
              placeholder="Ex: notebook, construcao, saude..."
              value={termo}
              onChange={(e) => setTermo(e.target.value)}
              className="text-sm w-64"
              onKeyDown={(e) => e.key === "Enter" && buscar()}
            />
            <select
              value={uf}
              onChange={(e) => setUf(e.target.value)}
              className="text-xs border rounded px-2 py-1 bg-white text-gray-700"
            >
              <option value="">Todos os estados</option>
              {UFS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
            <Button size="sm" onClick={() => buscar()} disabled={loading} className="gap-1 text-xs">
              {loading ? "Buscando..." : <><Search className="w-3 h-3" /> Buscar Panorama</>}
            </Button>
          </div>
        </CardContent>
      </Card>

      {data && (
        <>
          {/* Cards de Resumo */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card className="bg-blue-50 border-blue-200">
              <CardContent className="p-4">
                <div className="flex items-center gap-2 text-blue-700 text-sm font-medium">
                  <Zap className="w-4 h-4" />
                  Abertas Agora
                </div>
                <div className="text-2xl font-bold text-blue-900 mt-1">{data.resumo.presente}</div>
                <p className="text-xs text-blue-600">licitacoes em andamento</p>
              </CardContent>
            </Card>

            <Card className="bg-amber-50 border-amber-200">
              <CardContent className="p-4">
                <div className="flex items-center gap-2 text-amber-700 text-sm font-medium">
                  <Calendar className="w-4 h-4" />
                  Planejado (PCA)
                </div>
                <div className="text-2xl font-bold text-amber-900 mt-1">{data.resumo.futuro}</div>
                <p className="text-xs text-amber-600">compras previstas</p>
              </CardContent>
            </Card>

            <Card className="bg-green-50 border-green-200">
              <CardContent className="p-4">
                <div className="flex items-center gap-2 text-green-700 text-sm font-medium">
                  <TrendingUp className="w-4 h-4" />
                  Historico
                </div>
                <div className="text-2xl font-bold text-green-900 mt-1">{data.resumo.passado}</div>
                <p className="text-xs text-green-600">contratos homologados</p>
              </CardContent>
            </Card>

            <Card className="bg-red-50 border-red-200">
              <CardContent className="p-4">
                <div className="flex items-center gap-2 text-red-700 text-sm font-medium">
                  <AlertTriangle className="w-4 h-4" />
                  Descoberto
                </div>
                <div className="text-2xl font-bold text-red-900 mt-1">{data.resumo.descoberto}</div>
                <p className="text-xs text-red-600">fracassadas/desertas</p>
              </CardContent>
            </Card>
          </div>

          {/* PRESENTE */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm text-blue-800">
                <Zap className="w-4 h-4" />
                PRESENTE — Licitacoes Abertas ({data.presente.count})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {data.presente.licitacoes.length === 0 ? (
                <p className="text-xs text-slate-400">Nenhuma licitacao aberta encontrada com esse termo.</p>
              ) : (
                data.presente.licitacoes.map((l, i) => (
                  <a
                    key={i}
                    href={l.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col rounded border border-blue-100 bg-blue-50/50 px-3 py-2 text-xs hover:bg-blue-100 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-blue-900 line-clamp-1 flex-1">{l.objeto}</span>
                      <span className="text-blue-700 font-medium shrink-0">{formatCurrency(l.valorEstimado)}</span>
                    </div>
                    <div className="flex gap-3 mt-1 text-slate-500">
                      <span>{l.uf} · {l.orgao}</span>
                      <span className="ml-auto">Encerra: {l.dataEncerramento ? new Date(l.dataEncerramento).toLocaleDateString("pt-BR") : "N/A"}</span>
                    </div>
                  </a>
                ))
              )}
            </CardContent>
          </Card>

          {/* FUTURO */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm text-amber-800">
                <Calendar className="w-4 h-4" />
                FUTURO — Plano de Contratacoes ({data.futuro.count})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <div className="p-2 bg-amber-50 rounded border border-amber-100">
                  <p className="text-xs text-amber-600">Valor Total Previsto</p>
                  <p className="text-lg font-bold text-amber-900">{formatCurrency(data.futuro.valorTotal)}</p>
                </div>
                <div className="p-2 bg-amber-50 rounded border border-amber-100">
                  <p className="text-xs text-amber-600">Orgaos Interessados</p>
                  <p className="text-lg font-bold text-amber-900">{data.futuro.orgaos.length}</p>
                </div>
              </div>

              {data.futuro.orgaos.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold mb-2 text-slate-700">Top Orgaos</h4>
                  <div className="space-y-1">
                    {data.futuro.orgaos.slice(0, 8).map((o, i) => (
                      <div key={i} className="flex justify-between text-xs px-2 py-1 rounded bg-amber-50/50">
                        <span className="text-slate-700">{o.nome}</span>
                        <span className="text-amber-700 font-medium">{o.count} itens · {formatCurrency(o.valor)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* PASSADO */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm text-green-800">
                <TrendingUp className="w-4 h-4" />
                PASSADO — Precos Praticados ({data.passado.count} contratos)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <div className="p-2 bg-green-50 rounded border border-green-100">
                  <p className="text-xs text-green-600">Preco Medio</p>
                  <p className="text-lg font-bold text-green-900">{formatCurrency(data.passado.precoMedio)}</p>
                </div>
                {data.passado.faixa && (
                  <>
                    <div className="p-2 bg-green-50 rounded border border-green-100">
                      <p className="text-xs text-green-600">Menor Preco</p>
                      <p className="text-lg font-bold text-green-900">{formatCurrency(data.passado.faixa.min)}</p>
                    </div>
                    <div className="p-2 bg-green-50 rounded border border-green-100">
                      <p className="text-xs text-green-600">Maior Preco</p>
                      <p className="text-lg font-bold text-green-900">{formatCurrency(data.passado.faixa.max)}</p>
                    </div>
                  </>
                )}
              </div>

              {data.passado.topVencedores.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold mb-2 text-slate-700 flex items-center gap-1">
                    <Award className="w-3 h-3" /> Top Vencedores
                  </h4>
                  <div className="space-y-1">
                    {data.passado.topVencedores.slice(0, 8).map((v, i) => (
                      <div key={i} className="flex justify-between text-xs px-2 py-1 rounded bg-green-50/50">
                        <span className="text-slate-700">{v.nome}</span>
                        <span className="text-green-700 font-medium">{v.count} vitorias · {formatCurrency(v.valorTotal)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {Object.keys(data.passado.ufs).length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold mb-2 text-slate-700 flex items-center gap-1">
                    <MapPin className="w-3 h-3" /> Por Estado
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(data.passado.ufs)
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 10)
                      .map(([u, c]) => (
                        <span key={u} className="text-xs bg-green-100 px-2 py-1 rounded text-green-800">
                          {u}: {c}
                        </span>
                      ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* DESCOBERTO */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm text-red-800">
                <AlertTriangle className="w-4 h-4" />
                DESCOBERTO — Oportunidades Fracassadas ({data.descoberto.count})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {data.descoberto.itens.length === 0 ? (
                <p className="text-xs text-slate-400">Nenhuma licitacao fracassada encontrada.</p>
              ) : (
                data.descoberto.itens.map((it, i) => (
                  <a
                    key={i}
                    href={it.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col rounded border border-red-100 bg-red-50/50 px-3 py-2 text-xs hover:bg-red-100 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-red-900 line-clamp-1 flex-1">{it.objeto}</span>
                      <span className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium ${it.situacao === "Deserta" ? "bg-orange-100 text-orange-700" : "bg-red-100 text-red-700"}`}>
                        {it.situacao}
                      </span>
                    </div>
                    <div className="flex gap-3 mt-1 text-slate-500">
                      <span>{it.uf}{it.municipio ? ` · ${it.municipio}` : ""}</span>
                      <span className="truncate">{it.orgao}</span>
                      {it.valor && it.valor > 0 && (
                        <span className="ml-auto shrink-0 text-red-700 font-medium">{formatCurrency(it.valor)}</span>
                      )}
                    </div>
                  </a>
                ))
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}


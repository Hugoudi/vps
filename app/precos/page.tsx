"use client";

/**
 * /precos — Radar de Preços
 *
 * O usuário digita um produto ("café 3 corações") e vê:
 *  1. Previsão do vencedor — preço alvo (mediana homologada vigente),
 *     faixa provável P25–P75, min/max histórico, tendência e confiança.
 *  2. Modelos/apresentações — cada variante com sua faixa min→mediana→max.
 *  3. Atas vigentes — onde dá pra fazer adesão (carona) agora.
 *  4. Tabela completa de itens com preço, fornecedor, órgão e UF.
 */

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Search, Loader2, TrendingUp, TrendingDown, Minus, Target,
  MapPin, Building2, ExternalLink, Tag,
} from "lucide-react";

const BR_UFS = ["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"];

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const fmt = (v: number | null | undefined) => (v == null ? "—" : BRL.format(v));

interface PrecoItem {
  id: string; descricao: string; unidade: string | null; marca: string | null;
  quantidade: number | null; valorUnitario: number; valorTipo: string | null;
  fonteTipo: number | null; fornecedorNome: string | null; orgaoNome: string | null;
  uf: string | null; municipio: string | null;
  dataHomologacao: string | null; vigenciaFim: string | null;
  vigente: boolean; ataKey: string;
}
interface PrecoGrupo {
  grupo: string; exemplos: string[]; total: number; homologados: number;
  vigentes: number; minimo: number; maximo: number; mediana: number;
  medianaVigentes: number | null; unidade: string | null;
}
interface PrecoPrevisao {
  precoAlvo: number | null; faixaProvavel: [number, number] | null;
  minimoPraticado: number | null; maximoPraticado: number | null;
  amostra: number; confianca: "alta" | "media" | "baixa" | null;
  tendencia: "subindo" | "caindo" | "estavel" | null; baseadoEm: string;
}
interface AtaVigente {
  ataKey: string; orgaoNome: string | null; municipio: string | null;
  uf: string | null; vigenciaFim: string | null; itens: number; menorPreco: number;
}
interface PrecosResult {
  query: string; tokens: string[]; uf: string | null; meses: number;
  atasCandidatas: number; atasHidratadasAgora: number;
  itens: PrecoItem[]; stats: { total: number; minimo: number; maximo: number; mediana: number };
  grupos: PrecoGrupo[]; previsao: PrecoPrevisao | null; atasVigentes: AtaVigente[];
}

const CONFIANCA: Record<string, { label: string; cls: string }> = {
  alta:  { label: "Alta",  cls: "bg-emerald-100 text-emerald-700 border-emerald-300" },
  media: { label: "Média", cls: "bg-amber-100 text-amber-700 border-amber-300" },
  baixa: { label: "Baixa", cls: "bg-red-100 text-red-700 border-red-300" },
};

/** Barra de faixa: min ──● mediana ── max */
function FaixaPreco({ min, med, max }: { min: number; med: number; max: number }) {
  const pos = max > min ? ((med - min) / (max - min)) * 100 : 50;
  return (
    <div className="flex items-center gap-2 w-full">
      <span className="text-xs font-semibold text-emerald-700 whitespace-nowrap">{fmt(min)}</span>
      <div className="relative flex-1 h-1.5 bg-slate-200 rounded-full">
        <div
          className="absolute w-3 h-3 bg-purple-600 rounded-full border-2 border-white shadow -top-[3px]"
          style={{ left: `calc(${pos}% - 6px)` }}
          title={`Mediana ${fmt(med)}`}
        />
      </div>
      <span className="text-xs font-semibold text-red-600 whitespace-nowrap">{fmt(max)}</span>
    </div>
  );
}

export default function PrecosPage() {
  const [q, setQ] = useState("");
  const [uf, setUf] = useState("");
  const [meses, setMeses] = useState("6");
  const [busca, setBusca] = useState<{ q: string; uf: string; meses: string } | null>(null);

  const { data, isFetching } = useQuery<PrecosResult>({
    queryKey: ["precos", busca],
    enabled: !!busca && busca.q.trim().length >= 2,
    queryFn: () =>
      fetch(`/api/precos?q=${encodeURIComponent(busca!.q)}&uf=${busca!.uf}&meses=${busca!.meses}`)
        .then((r) => r.json()),
    staleTime: 60_000,
  });

  const buscar = () => {
    if (q.trim().length >= 2) setBusca({ q: q.trim(), uf, meses });
  };

  const tendencia = data?.previsao?.tendencia;
  const conf = data?.previsao?.confianca ? CONFIANCA[data.previsao.confianca] : null;

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-4">
      <PageHeader
        title="Radar de Preços"
        subtitle="Preços unitários praticados em atas e contratos do PNCP — veja a previsão do preço vencedor."
      />

      {/* Busca */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-wrap gap-2">
            <Input
              placeholder="Ex: café 3 corações, álcool 70, notebook i5..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && buscar()}
              className="flex-1 min-w-[220px] h-10"
            />
            <select
              value={uf}
              onChange={(e) => setUf(e.target.value)}
              className="text-sm border rounded px-2 h-10 bg-white text-gray-700"
            >
              <option value="">Todas as UFs</option>
              {BR_UFS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
            <select
              value={meses}
              onChange={(e) => setMeses(e.target.value)}
              className="text-sm border rounded px-2 h-10 bg-white text-gray-700"
            >
              {[3, 6, 12, 24].map((m) => <option key={m} value={m}>Últimos {m} meses</option>)}
            </select>
            <Button onClick={buscar} disabled={isFetching || q.trim().length < 2} className="gap-2 h-10">
              {isFetching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              Buscar
            </Button>
          </div>
          <p className="text-[11px] text-gray-400 mt-2">
            A busca aprende com o uso: cada pesquisa hidrata mais itens do PNCP e a cobertura melhora sozinha.
          </p>
        </CardContent>
      </Card>

      {isFetching && (
        <p className="text-sm text-gray-500 flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Buscando e hidratando itens do PNCP...
        </p>
      )}

      {data && !isFetching && (
        <>
          {/* ── Previsão do vencedor ── */}
          {data.previsao ? (
            <Card className="border-purple-200 bg-gradient-to-br from-purple-50 to-white">
              <CardContent className="p-5">
                <div className="flex items-center gap-2 mb-3">
                  <Target className="w-4 h-4 text-purple-600" />
                  <h2 className="font-semibold text-gray-800">Previsão do preço vencedor</h2>
                  {conf && (
                    <Badge className={`${conf.cls} border text-xs`}>confiança {conf.label}</Badge>
                  )}
                  {tendencia && (
                    <Badge className="bg-slate-100 text-slate-600 border-slate-200 border text-xs gap-1">
                      {tendencia === "subindo" ? <TrendingUp className="w-3 h-3" /> :
                       tendencia === "caindo" ? <TrendingDown className="w-3 h-3" /> :
                       <Minus className="w-3 h-3" />}
                      {tendencia}
                    </Badge>
                  )}
                </div>
                <div className="flex flex-wrap items-end gap-6">
                  <div>
                    <div className="text-3xl font-bold text-purple-700">
                      {fmt(data.previsao.precoAlvo)}
                    </div>
                    <div className="text-xs text-gray-500">preço provável (mediana vigente)</div>
                  </div>
                  {data.previsao.faixaProvavel && (
                    <div>
                      <div className="text-lg font-semibold text-gray-700">
                        {fmt(data.previsao.faixaProvavel[0])} – {fmt(data.previsao.faixaProvavel[1])}
                      </div>
                      <div className="text-xs text-gray-500">faixa provável do vencedor (P25–P75)</div>
                    </div>
                  )}
                  <div className="text-xs text-gray-500 space-y-0.5">
                    <div>Piso praticado: <strong className="text-emerald-700">{fmt(data.previsao.minimoPraticado)}</strong></div>
                    <div>Teto praticado: <strong className="text-red-600">{fmt(data.previsao.maximoPraticado)}</strong></div>
                  </div>
                </div>
                <p className="text-[11px] text-gray-400 mt-3">{data.previsao.baseadoEm}</p>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="p-5 text-sm text-gray-500">
                {data.stats.total === 0
                  ? "Nenhum item encontrado ainda — a cobertura cresce a cada busca. Tente termos mais genéricos ou outra UF."
                  : "Itens encontrados, mas nenhum homologado vigente para prever — veja a tabela abaixo."}
              </CardContent>
            </Card>
          )}

          {/* ── Modelos × Atas vigentes ── */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardContent className="p-4">
                <h3 className="font-semibold text-gray-800 text-sm mb-3 flex items-center gap-2">
                  <Tag className="w-4 h-4 text-purple-600" /> Modelos / apresentações
                </h3>
                {data.grupos.length === 0 ? (
                  <p className="text-xs text-gray-400 italic">Sem grupos ainda.</p>
                ) : (
                  <div className="space-y-4">
                    {data.grupos.map((g) => (
                      <div key={g.grupo} className="space-y-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-medium text-gray-700 capitalize">
                            {g.grupo === "outros" ? "Sem especificação" : g.grupo}
                          </span>
                          <span className="text-[10px] text-gray-400 whitespace-nowrap">
                            {g.total} item{g.total !== 1 ? "s" : ""} · {g.homologados} homol.
                            {g.unidade ? ` · ${g.unidade}` : ""}
                          </span>
                        </div>
                        <FaixaPreco min={g.minimo} med={g.mediana} max={g.maximo} />
                        <div className="text-[10px] text-gray-400 truncate">
                          {g.exemplos[0]}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <h3 className="font-semibold text-gray-800 text-sm mb-3 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-emerald-600" /> Atas vigentes (adesão possível)
                </h3>
                {data.atasVigentes.length === 0 ? (
                  <p className="text-xs text-gray-400 italic">
                    Nenhuma ata vigente com esse item ainda — elas aparecem conforme a cobertura cresce.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {data.atasVigentes.map((a) => (
                      <div key={a.ataKey} className="border rounded-lg p-2.5 text-xs">
                        <div className="font-medium text-gray-700 truncate">
                          {a.orgaoNome ?? "Órgão"}
                        </div>
                        <div className="text-gray-500 flex items-center gap-1 mt-0.5">
                          <MapPin className="w-3 h-3" />
                          {a.municipio ?? "—"}/{a.uf ?? "—"} · vigente até{" "}
                          {a.vigenciaFim ? new Date(a.vigenciaFim).toLocaleDateString("pt-BR") : "—"}
                        </div>
                        <div className="text-emerald-700 font-semibold mt-1">
                          a partir de {fmt(a.menorPreco)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* ── Todos os itens ── */}
          <Card>
            <CardContent className="p-4">
              <h3 className="font-semibold text-gray-800 text-sm mb-3">
                Todos os itens encontrados ({data.itens.length})
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-gray-400 border-b">
                      <th className="pb-2 pr-3">Preço unit.</th>
                      <th className="pb-2 pr-3">Item</th>
                      <th className="pb-2 pr-3">Fornecedor</th>
                      <th className="pb-2 pr-3">Órgão / Local</th>
                      <th className="pb-2 pr-3">Data</th>
                      <th className="pb-2">Tipo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.itens.map((i) => (
                      <tr key={i.id} className="border-b last:border-0 hover:bg-slate-50">
                        <td className="py-2 pr-3 font-bold text-purple-700 whitespace-nowrap">
                          {fmt(i.valorUnitario)}
                          <div className="text-[10px] font-normal text-gray-400">{i.unidade ?? ""}</div>
                        </td>
                        <td className="py-2 pr-3 text-gray-700 max-w-[280px]">
                          <div className="truncate" title={i.descricao}>{i.descricao}</div>
                          {i.marca && <div className="text-[10px] text-gray-400">{i.marca}</div>}
                        </td>
                        <td className="py-2 pr-3 text-gray-600 max-w-[160px]">
                          <div className="truncate">{i.fornecedorNome ?? "—"}</div>
                        </td>
                        <td className="py-2 pr-3 text-gray-600 max-w-[200px]">
                          <div className="truncate">{i.orgaoNome ?? "—"}</div>
                          <div className="text-[10px] text-gray-400">
                            {i.municipio ?? "—"}/{i.uf ?? "—"}
                          </div>
                        </td>
                        <td className="py-2 pr-3 text-gray-500 whitespace-nowrap">
                          {i.dataHomologacao ? new Date(i.dataHomologacao).toLocaleDateString("pt-BR") : "—"}
                        </td>
                        <td className="py-2">
                          <div className="flex gap-1 flex-wrap">
                            <Badge className={`text-[10px] border ${i.valorTipo === "HOMOLOGADO" ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-50 text-slate-500 border-slate-200"}`}>
                              {i.valorTipo === "HOMOLOGADO" ? "Homologado" : "Estimado"}
                            </Badge>
                            {i.fonteTipo === 99 && (
                              <Badge className="text-[10px] bg-blue-50 text-blue-700 border-blue-200 border">Ata</Badge>
                            )}
                            {i.vigente && (
                              <Badge className="text-[10px] bg-purple-50 text-purple-700 border-purple-200 border">Vigente</Badge>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {data.itens.length === 0 && (
                  <p className="text-xs text-gray-400 italic py-4">Nenhum item hidratado ainda para esse termo/UF.</p>
                )}
              </div>
              {data.atasHidratadasAgora > 0 && (
                <p className="text-[10px] text-gray-400 mt-2">
                  +{data.atasHidratadasAgora} fonte(s) hidratada(s) agora — repita a busca para mais cobertura.
                </p>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

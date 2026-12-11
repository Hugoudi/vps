"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Search } from "lucide-react";
import { UFS } from "./utils";
import type { FracassadasData } from "./types";

function DescobertoPainel({ search }: { search: { uf: string; termo: string; dias: string } | null }) {
  const params = search
    ? new URLSearchParams(Object.entries(search).filter(([, v]) => v).map(([k, v]) => [k, v])).toString()
    : null;

  const { data, isLoading } = useQuery<FracassadasData>({
    queryKey: ["fracassadas", search],
    queryFn: () => fetch(`/api/market-price/fracassadas?${params}`).then((r) => r.json()),
    enabled: !!search,
    staleTime: 10 * 60_000,
  });

  if (!search) return <p className="text-sm text-slate-400">Selecione os filtros e clique em Buscar.</p>;
  if (isLoading) return <p className="text-sm text-slate-500 animate-pulse">Buscando no PNCP (pode demorar até 30s)...</p>;
  if (!data || data.total === 0) return (
    <div className="space-y-2">
      <p className="text-sm text-slate-500">Nenhuma licitação fracassada/deserta encontrada com esses filtros.</p>
      {data?.message && <p className="text-xs text-amber-600">{data.message}</p>}
    </div>
  );

  return (
    <div className="space-y-5">
      <p className="text-xs text-amber-700 font-medium">{data.total} licitação(ões) sem fornecedor nos últimos {data.periodo?.dias} dias</p>
      {data.porUf.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold mb-2 text-slate-700">Por Estado</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {data.porUf.slice(0, 9).map((u) => (
              <div key={u.uf} className="rounded border border-amber-100 bg-amber-50 px-3 py-2">
                <p className="font-bold text-amber-800 text-sm">{u.uf}</p>
                <p className="text-xs text-slate-600">{u.total} licitação(ões)</p>
                <p className="text-[10px] text-slate-500">{u.desertas} desertas · {u.fracassadas} fracassadas</p>
              </div>
            ))}
          </div>
        </div>
      )}
      {data.porObjeto.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold mb-2 text-slate-700">Itens Mais Difíceis de Contratar</h3>
          <div className="space-y-2">
            {data.porObjeto.slice(0, 10).map((o, i) => (
              <div key={i} className="flex items-start gap-3 rounded border border-slate-200 px-3 py-2 text-xs">
                <span className="text-amber-500 font-bold text-sm w-5 shrink-0">{o.ocorrencias}×</span>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-slate-800 line-clamp-1 capitalize">{o.objeto}</p>
                  <p className="text-slate-500">{o.ufs.join(", ")} · {o.situacoes.join("/")}</p>
                </div>
                {o.valorMedio > 0 && (
                  <span className="text-slate-600 shrink-0">
                    {o.valorMedio.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {data.itens.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold mb-2 text-slate-700">Licitações Recentes Sem Fornecedor</h3>
          <div className="space-y-2">
            {data.itens.slice(0, 15).map((it, i) => (
              <a key={i} href={it.url} target="_blank" rel="noopener noreferrer"
                className="flex flex-col rounded border border-red-100 bg-red-50 px-3 py-2 text-xs hover:bg-red-100 transition-colors">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-red-900 line-clamp-1 flex-1">{it.objeto}</span>
                  <span className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium ${
                    it.situacao === "Deserta" ? "bg-orange-100 text-orange-700" : "bg-red-100 text-red-700"
                  }`}>{it.situacao}</span>
                </div>
                <div className="flex gap-3 mt-1 text-slate-500">
                  <span>{it.uf}{it.municipio ? ` · ${it.municipio}` : ""}</span>
                  <span className="truncate">{it.orgao}</span>
                  {it.valor && it.valor > 0 && (
                    <span className="ml-auto shrink-0">
                      {it.valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })}
                    </span>
                  )}
                </div>
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function TabDescoberto() {
  const [descUf, setDescUf] = useState("");
  const [descTermo, setDescTermo] = useState("");
  const [descDias, setDescDias] = useState("90");
  const [descSearch, setDescSearch] = useState<{ uf: string; termo: string; dias: string } | null>(null);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <AlertTriangle className="w-4 h-4 text-amber-500" />
          Mercado Descoberto — Licitações Fracassadas e Desertas
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-slate-500">
          Licitações onde nenhum fornecedor apareceu (deserta) ou as propostas foram inválidas (fracassada).
          São oportunidades diretas — o órgão vai relicitar e você pode ser o único concorrente.
        </p>
        <div className="flex flex-wrap gap-2">
          <select
            value={descUf}
            onChange={(e) => setDescUf(e.target.value)}
            className="text-xs border rounded px-2 py-1 bg-white text-gray-700"
          >
            <option value="">Todos os estados</option>
            {UFS.map(u => <option key={u} value={u}>{u}</option>)}
          </select>
          <Input
            placeholder="Termo (ex: notebook)"
            value={descTermo}
            onChange={(e) => setDescTermo(e.target.value)}
            className="text-xs h-7 w-40"
          />
          <select
            value={descDias}
            onChange={(e) => setDescDias(e.target.value)}
            className="text-xs border rounded px-2 py-1 bg-white text-gray-700"
          >
            <option value="30">Últimos 30 dias</option>
            <option value="60">Últimos 60 dias</option>
            <option value="90">Últimos 90 dias</option>
            <option value="180">Últimos 180 dias</option>
          </select>
          <Button
            size="sm"
            onClick={() => setDescSearch({ uf: descUf, termo: descTermo, dias: descDias })}
            className="gap-1 text-xs h-7"
          >
            <Search className="w-3 h-3" /> Buscar
          </Button>
        </div>
        <DescobertoPainel search={descSearch} />
      </CardContent>
    </Card>
  );
}

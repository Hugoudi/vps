"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Building2, ExternalLink, Loader2 } from "lucide-react";
import { fmtCurrency, fmtDate } from "./utils";
import type { CnpjData } from "./types";

export function TabCnpj() {
  const [cnpjSearch, setCnpjSearch] = useState("");
  const [cnpjVersion, setCnpjVersion] = useState(0);

  const { data: cnpjData, isLoading: loadingCnpj } = useQuery<CnpjData>({
    queryKey: ["cnpj-data", cnpjSearch, cnpjVersion],
    queryFn: () => fetch(`/api/market-price/by-cnpj?cnpj=${encodeURIComponent(cnpjSearch)}`).then((r) => r.json()),
    staleTime: 10 * 60_000,
    enabled: cnpjVersion > 0 && cnpjSearch.length === 14,
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Pesquisa por CNPJ de Fornecedor</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2">
          <Input
            placeholder="Digite o CNPJ (somente números)"
            value={cnpjSearch}
            onChange={(e) => { setCnpjSearch(e.target.value.replace(/\D/g, "").slice(0, 14)); setCnpjVersion(0); }}
            onKeyDown={(e) => { if (e.key === "Enter" && cnpjSearch.length === 14) setCnpjVersion((v) => v + 1); }}
            maxLength={18}
            className="flex-1"
          />
          <Button disabled={cnpjSearch.length !== 14 || loadingCnpj} onClick={() => setCnpjVersion((v) => v + 1)}>
            {loadingCnpj ? <Loader2 className="w-4 h-4 animate-spin" /> : "Buscar"}
          </Button>
        </div>
        <p className="text-xs text-slate-400">Busca no Portal PNCP + banco interno. Pode levar alguns segundos.</p>

        {loadingCnpj && (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            Consultando PNCP...
          </div>
        )}

        {cnpjData?.error && (
          <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">⚠️ {cnpjData.error}</p>
        )}

        {cnpjData && !cnpjData.error && (
          <div className="space-y-5">
            {cnpjData.empresa ? (
              <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg">
                <div className="flex items-start gap-3">
                  <Building2 className="w-5 h-5 text-blue-600 mt-0.5 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-slate-800">{cnpjData.empresa.razaoSocial ?? "Razão social não disponível"}</p>
                    {cnpjData.empresa.nomeFantasia && <p className="text-sm text-slate-500">{cnpjData.empresa.nomeFantasia}</p>}
                    <p className="text-xs text-slate-400 mt-0.5">{cnpjData.cnpjFormatado}</p>
                    <div className="flex flex-wrap gap-2 mt-2">
                      {cnpjData.empresa.municipio && (
                        <span className="text-xs bg-white border px-2 py-0.5 rounded">
                          📍 {cnpjData.empresa.municipio}{cnpjData.empresa.uf ? `/${cnpjData.empresa.uf}` : ""}
                        </span>
                      )}
                      {cnpjData.empresa.porte && <span className="text-xs bg-white border px-2 py-0.5 rounded">{cnpjData.empresa.porte}</span>}
                      {cnpjData.empresa.situacao && <span className="text-xs bg-white border px-2 py-0.5 rounded">{cnpjData.empresa.situacao}</span>}
                      {cnpjData.empresa.cnae && (
                        <span className="text-xs bg-white border px-2 py-0.5 rounded truncate max-w-[220px]" title={cnpjData.empresa.cnae}>
                          {cnpjData.empresa.cnae}
                        </span>
                      )}
                      {cnpjData.empresa.naturezaJuridica && <span className="text-xs bg-white border px-2 py-0.5 rounded">{cnpjData.empresa.naturezaJuridica}</span>}
                      {cnpjData.empresa.dataAbertura && <span className="text-xs bg-white border px-2 py-0.5 rounded">📅 Abertura: {cnpjData.empresa.dataAbertura}</span>}
                      {cnpjData.empresa.capitalSocial && (
                        <span className="text-xs bg-white border px-2 py-0.5 rounded">💰 Capital: {fmtCurrency(Number(cnpjData.empresa.capitalSocial))}</span>
                      )}
                      {cnpjData.empresa.telefone && <span className="text-xs bg-white border px-2 py-0.5 rounded">📞 {cnpjData.empresa.telefone}</span>}
                      {cnpjData.empresa.email && <span className="text-xs bg-white border px-2 py-0.5 rounded truncate max-w-[200px]">✉️ {cnpjData.empresa.email}</span>}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-3 bg-slate-50 border rounded-lg text-sm text-slate-500">
                Dados cadastrais não encontrados no PNCP para este CNPJ.
              </div>
            )}

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-3 bg-blue-50 rounded-lg">
                <p className="text-xs text-slate-500">Licitações no PNCP</p>
                <p className="text-2xl font-bold text-blue-600">{cnpjData.totalPncp ?? 0}</p>
              </div>
              <div className="p-3 bg-indigo-50 rounded-lg">
                <p className="text-xs text-slate-500">Registros internos</p>
                <p className="text-2xl font-bold text-indigo-600">{cnpjData.totalInterno ?? 0}</p>
              </div>
              <div className="p-3 bg-green-50 rounded-lg">
                <p className="text-xs text-slate-500">Valor médio</p>
                <p className="text-xl font-bold text-green-600">{fmtCurrency(cnpjData.mediaValores)}</p>
              </div>
              <div className="p-3 bg-purple-50 rounded-lg">
                <p className="text-xs text-slate-500">Estados atuantes</p>
                <p className="text-2xl font-bold text-purple-600">{cnpjData.regioes?.length ?? 0}</p>
              </div>
            </div>

            {cnpjData.fonte && <p className="text-xs text-slate-400">Fonte: {cnpjData.fonte}</p>}

            {cnpjData.totalOcorrencias === 0 && (
              <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                ⚠️ Nenhuma licitação encontrada para este CNPJ no PNCP ou banco interno.
              </p>
            )}

            {cnpjData.licitacoesRecentes && cnpjData.licitacoesRecentes.length > 0 && (
              <div>
                <h3 className="font-semibold mb-2">Licitações encontradas ({cnpjData.licitacoesRecentes.length})</h3>
                <div className="space-y-2">
                  {cnpjData.licitacoesRecentes.map((l, i) => (
                    <div key={i} className="p-3 border rounded-lg hover:bg-slate-50 transition-colors">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-slate-800 truncate">{l.orgao}</p>
                          {l.objeto && <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{l.objeto}</p>}
                        </div>
                        <div className="text-right shrink-0">
                          {l.valor > 0 && <p className="text-sm font-bold text-green-700">{fmtCurrency(l.valor)}</p>}
                          {l.data && <p className="text-[10px] text-slate-400">{fmtDate(l.data.split("T")[0])}</p>}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 mt-2">
                        <span className="text-[10px] bg-slate-100 px-2 py-0.5 rounded">{l.uf}</span>
                        {l.modalidade && <span className="text-[10px] bg-slate-100 px-2 py-0.5 rounded">{l.modalidade}</span>}
                        {l.pncpUrl && (
                          <a href={l.pncpUrl} target="_blank" rel="noopener noreferrer"
                            className="ml-auto inline-flex items-center gap-1 text-xs text-blue-600 hover:underline">
                            PNCP <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(cnpjData.regioes?.length ?? 0) > 0 && (
              <div>
                <h3 className="font-semibold mb-2">Atuação por Estado</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {cnpjData.regioes.map((r) => (
                    <div key={r.uf} className="p-3 border rounded-lg">
                      <div className="flex justify-between items-center mb-1">
                        <p className="font-semibold text-sm">{r.uf}</p>
                        <Badge variant="outline">{r.ocorrencias} ocorrência(s)</Badge>
                      </div>
                      {r.orgaos && r.orgaos.length > 0 && <p className="text-xs text-slate-500 truncate">{r.orgaos.join(" · ")}</p>}
                      {r.objetos && r.objetos.length > 0 && <p className="text-xs text-slate-400 mt-0.5 line-clamp-1">{r.objetos[0]}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

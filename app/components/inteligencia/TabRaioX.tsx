"use client";

import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Building2, ExternalLink, Loader2, Microscope, Search, TrendingUp, TrendingDown, BarChart2, Users, Package } from "lucide-react";
import { fmtCurrency, fmtDate } from "./utils";
import type { RaioXData } from "./types";

export function TabRaioX({ initialCnpj }: { initialCnpj?: string }) {
  const [raioCnpj, setRaioCnpj] = useState(initialCnpj ?? "");
  const [raioTrigger, setRaioTrigger] = useState(0);

  useEffect(() => {
    if (initialCnpj && initialCnpj.length === 14) {
      setRaioCnpj(initialCnpj);
      setRaioTrigger((p) => p + 1);
    }
  }, [initialCnpj]);

  const { data: raioXData, isLoading: loadingRaioX } = useQuery<RaioXData>({
    queryKey: ["raio-x", raioCnpj, raioTrigger],
    queryFn: () => fetch(`/api/competitors/raio-x?cnpj=${raioCnpj}`).then((r) => r.json()),
    staleTime: 15 * 60_000,
    enabled: raioTrigger > 0 && raioCnpj.length === 14,
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Microscope className="w-4 h-4" />
          Raio-X do Concorrente
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-slate-500">
          Informe o CNPJ do concorrente para ver: licitações ganhas, maiores clientes, sazonalidade, importações e margem estimada de revenda.
        </p>
        <div className="flex gap-2">
          <Input
            placeholder="CNPJ do concorrente (só números)"
            value={raioCnpj}
            onChange={(e) => setRaioCnpj(e.target.value.replace(/\D/g, ""))}
            maxLength={14}
            className="flex-1"
          />
          <Button onClick={() => setRaioTrigger((p) => p + 1)} disabled={raioCnpj.length !== 14}>
            <Search className="w-4 h-4 mr-2" />
            Analisar
          </Button>
        </div>

        {loadingRaioX && (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            Buscando PNCP + COMEX STAT... (pode levar até 30s)
          </div>
        )}

        {raioXData?.error && (
          <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">⚠️ {raioXData.error}</p>
        )}

        {raioXData && !raioXData.error && (() => {
          const d = raioXData;
          const riscoColor = d.resumo.riscoConcentracao === "alto"
            ? "text-red-600 bg-red-50"
            : d.resumo.riscoConcentracao === "médio"
            ? "text-amber-600 bg-amber-50"
            : "text-green-600 bg-green-50";

          return (
            <div className="space-y-6">
              {d.empresa && (
                <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg">
                  <div className="flex items-start gap-3">
                    <Building2 className="w-5 h-5 text-blue-600 mt-0.5 shrink-0" />
                    <div className="flex-1 min-w-0 space-y-2">
                      <div>
                        <p className="font-bold text-slate-800">{d.empresa.razaoSocial ?? "—"}</p>
                        {d.empresa.nomeFantasia && <p className="text-sm text-slate-500">{d.empresa.nomeFantasia}</p>}
                        <p className="text-xs text-slate-400 mt-0.5">{d.cnpjFormatado} · CNPJ Raiz: {d.empresa.cnpjRaiz}</p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {d.empresa.municipio && <span className="text-xs bg-white border px-2 py-0.5 rounded">📍 {d.empresa.municipio}{d.empresa.uf ? `/${d.empresa.uf}` : ""}</span>}
                        {d.empresa.porte && <span className="text-xs bg-white border px-2 py-0.5 rounded">{d.empresa.porte}</span>}
                        {d.empresa.situacao && (
                          <span className={`text-xs px-2 py-0.5 rounded border ${d.empresa.situacao.toLowerCase().includes("ativa") ? "bg-green-50 border-green-200 text-green-700" : "bg-red-50 border-red-200 text-red-700"}`}>
                            {d.empresa.situacao}
                          </span>
                        )}
                        {d.empresa.simplesNacional && <span className="text-xs bg-emerald-50 border border-emerald-200 text-emerald-700 px-2 py-0.5 rounded">Simples Nacional</span>}
                        {d.empresa.mei && <span className="text-xs bg-violet-50 border border-violet-200 text-violet-700 px-2 py-0.5 rounded">MEI</span>}
                      </div>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-600">
                        {d.empresa.capitalSocial && <span>💰 Capital: R$ {parseFloat(d.empresa.capitalSocial).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</span>}
                        {d.empresa.dataAbertura && <span>📅 Desde: {d.empresa.dataAbertura}</span>}
                        {d.empresa.telefone && <span>📞 {d.empresa.telefone}</span>}
                        {d.empresa.email && <span>✉️ {d.empresa.email}</span>}
                        {d.empresa.logradouro && (
                          <span className="col-span-2">🏠 {d.empresa.logradouro}{d.empresa.numero ? `, ${d.empresa.numero}` : ""}{d.empresa.bairro ? ` — ${d.empresa.bairro}` : ""}{d.empresa.cep ? ` (${d.empresa.cep})` : ""}</span>
                        )}
                      </div>
                      {d.empresa.cnae && (
                        <div className="text-xs">
                          <span className="text-slate-500">CNAE principal: </span>
                          <span className="text-slate-700">{d.empresa.cnaeSubclasse ? `${d.empresa.cnaeSubclasse} — ` : ""}{d.empresa.cnae}</span>
                        </div>
                      )}
                      {d.empresa.cnaesSecundarios?.length > 0 && (
                        <details className="text-xs">
                          <summary className="cursor-pointer text-slate-500 hover:text-slate-700">{d.empresa.cnaesSecundarios.length} atividades secundárias</summary>
                          <div className="mt-1 space-y-0.5 pl-2 border-l-2 border-blue-200">
                            {d.empresa.cnaesSecundarios.slice(0, 8).map((c, i) => (
                              <p key={i} className="text-slate-600">{c.codigo} — {c.descricao}</p>
                            ))}
                          </div>
                        </details>
                      )}
                      <p className="text-[10px] text-slate-400">{d.notaEmpresa}</p>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-start gap-2 p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-500">
                <span className="shrink-0 mt-0.5">ℹ️</span>
                <span>Contratos via <strong>PNCP Search</strong> (busca full-text por nome da empresa). Cobre contratos publicados no PNCP desde 2023.</span>
              </div>

              {d.resumo.totalLicitacoesGanhas === 0 && (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-center">
                  <p className="text-sm text-slate-600">Nenhum processo ativo encontrado no PNCP para este CNPJ.</p>
                  <p className="text-xs text-slate-400 mt-1">O fornecedor pode atuar em compras públicas via sistemas estaduais ou municipais ainda não integrados ao PNCP.</p>
                </div>
              )}

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-3 bg-slate-50 rounded-lg">
                  <p className="text-xs text-slate-500">Contratos no PNCP</p>
                  <p className="text-2xl font-bold text-slate-800">{d.resumo.totalLicitacoesGanhas}</p>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg">
                  <p className="text-xs text-slate-500">Volume contratado</p>
                  <p className="text-lg font-bold text-green-700">{fmtCurrency(d.resumo.valorTotalVendido)}</p>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg">
                  <p className="text-xs text-slate-500">Ticket médio</p>
                  <p className="text-lg font-bold text-blue-700">{fmtCurrency(d.resumo.valorMedioLicitacao)}</p>
                </div>
                <div className={`p-3 rounded-lg ${riscoColor}`}>
                  <p className="text-xs opacity-70">Risco concentração</p>
                  <p className="text-lg font-bold capitalize">{d.resumo.riscoConcentracao}</p>
                  <p className="text-[10px] opacity-60">{d.resumo.totalOrgaosAtendidos} órgão(s)</p>
                </div>
              </div>

              {d.insights.length > 0 && (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg space-y-1">
                  <p className="text-xs font-semibold text-amber-800 mb-2">💡 Inteligência Competitiva</p>
                  {d.insights.map((ins, i) => (
                    <p key={i} className="text-sm text-amber-900 flex gap-2"><span>•</span>{ins}</p>
                  ))}
                </div>
              )}

              {d.topOrgaos.length > 0 && (
                <div>
                  <h3 className="font-semibold mb-2 flex items-center gap-2"><Users className="w-4 h-4" /> Maiores Clientes (Órgãos)</h3>
                  <div className="space-y-2">
                    {d.topOrgaos.map((o, i) => (
                      <div key={i} className="p-3 border rounded-lg">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-slate-800 truncate">{o.nome}</p>
                            <p className="text-xs text-slate-500">{o.ufs.join(", ")} · {o.totalLicitacoes} licitações</p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-sm font-bold text-green-700">{fmtCurrency(o.valorTotal)}</p>
                            <p className="text-xs text-slate-500">{o.percentual}% do volume</p>
                          </div>
                        </div>
                        <div className="mt-2 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-blue-500 rounded-full" style={{ width: `${Math.min(o.percentual, 100)}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {d.sazonalidade.length > 0 && (
                  <div>
                    <h3 className="font-semibold mb-2 flex items-center gap-2"><BarChart2 className="w-4 h-4" /> Sazonalidade</h3>
                    <div className="space-y-1">
                      {d.sazonalidade.slice(0, 6).map((s, i) => {
                        const max = d.sazonalidade[0].count;
                        return (
                          <div key={i} className="flex items-center gap-2 text-xs">
                            <span className="w-20 text-slate-600 capitalize">{s.mes}</span>
                            <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${(s.count / max) * 100}%` }} />
                            </div>
                            <span className="text-slate-500 w-6 text-right">{s.count}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                {d.evolucaoAnual.length > 0 && (
                  <div>
                    <h3 className="font-semibold mb-2 flex items-center gap-2"><TrendingUp className="w-4 h-4" /> Evolução Anual</h3>
                    <div className="space-y-1">
                      {d.evolucaoAnual.map((a, i) => {
                        const max = Math.max(...d.evolucaoAnual.map((x) => x.valorTotal));
                        return (
                          <div key={i} className="flex items-center gap-2 text-xs">
                            <span className="w-10 text-slate-600">{a.ano}</span>
                            <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div className="h-full bg-green-500 rounded-full" style={{ width: `${max > 0 ? (a.valorTotal / max) * 100 : 0}%` }} />
                            </div>
                            <span className="text-slate-500 w-24 text-right">{fmtCurrency(a.valorTotal)}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {d.empresa?.socios && d.empresa.socios.length > 0 && (
                <div>
                  <h3 className="font-semibold mb-2 flex items-center gap-2"><Users className="w-4 h-4 text-indigo-500" /> Rede Societária</h3>
                  <div className="space-y-2">
                    {d.empresa.socios.map((s, i) => (
                      <div key={i} className="p-3 border rounded-lg bg-slate-50 flex items-start gap-3">
                        <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center text-sm font-bold shrink-0">
                          {s.nome?.charAt(0) ?? "?"}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-slate-800">{s.nome ?? "—"}</p>
                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5 text-xs text-slate-500">
                            {s.qualificacao && <span>{s.qualificacao}</span>}
                            {s.faixaEtaria && <span>Faixa etária: {s.faixaEtaria}</span>}
                            {s.dataEntrada && <span>Sócio desde: {new Date(s.dataEntrada).toLocaleDateString("pt-BR")}</span>}
                            {s.cpfMascarado && <span className="font-mono text-slate-400">CPF: {s.cpfMascarado}</span>}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  {d.notaSocios && <p className="text-[10px] text-slate-400 mt-2">{d.notaSocios}</p>}
                </div>
              )}

              {d.concorrentes?.length > 0 && (
                <div>
                  <h3 className="font-semibold mb-2 flex items-center gap-2"><Search className="w-4 h-4 text-orange-500" /> Concorrentes nos Mesmos Órgãos</h3>
                  <p className="text-xs text-slate-400 mb-2">Empresas que também venceram contratos nos principais clientes deste fornecedor.</p>
                  <div className="space-y-1.5">
                    {d.concorrentes.map((c, i) => (
                      <div key={i} className="flex items-center justify-between gap-2 p-2 border rounded-lg hover:bg-slate-50 text-sm">
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-slate-800 truncate">{c.nome || c.cnpj}</p>
                          <p className="text-xs text-slate-400 font-mono">{c.cnpj}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-bold text-orange-700">{fmtCurrency(c.valorTotal)}</p>
                          <p className="text-xs text-slate-400">{c.contratos} contrato(s)</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {d.analiseImportacoes.length > 0 && (
                <div>
                  <h3 className="font-semibold mb-1 flex items-center gap-2"><TrendingDown className="w-4 h-4 text-red-500" /> Importações × Margem Estimada</h3>
                  <p className="text-xs text-slate-400 mb-2">{d.nota}</p>
                  <div className="space-y-3">
                    {d.analiseImportacoes.map((imp, i) => (
                      <div key={i} className="p-3 border rounded-lg bg-slate-50">
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <div>
                            <p className="text-xs font-mono text-slate-500">NCM {imp.ncm}</p>
                            {imp.descricao && <p className="text-sm font-medium text-slate-800">{imp.descricao}</p>}
                          </div>
                          {imp.margemEstimadaPct != null && (
                            <span className={`text-sm font-bold px-2 py-0.5 rounded ${imp.margemEstimadaPct > 40 ? "bg-green-100 text-green-700" : imp.margemEstimadaPct > 20 ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"}`}>
                              Margem ~{imp.margemEstimadaPct}%
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs text-slate-600">
                          <div><p className="text-[10px] text-slate-500">Importado (CIF)</p>{fmtCurrency(imp.totalImportadoBRL)}</div>
                          <div><p className="text-[10px] text-slate-500">Preço venda (ARP)</p>{imp.valorMedioVendaBRL ? fmtCurrency(imp.valorMedioVendaBRL) : "—"}</div>
                          <div><p className="text-[10px] text-slate-500">Total KG</p>{imp.totalKG.toLocaleString("pt-BR")} kg</div>
                          <div><p className="text-[10px] text-slate-500">Origens</p>{imp.paisesOrigem.map((p) => p.pais).join(", ") || "—"}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {d.itensVendidos?.length > 0 && (
                <div>
                  <h3 className="font-semibold mb-2 flex items-center gap-2"><Package className="w-4 h-4 text-blue-500" /> Produtos Comercializados ({d.itensVendidos.length})</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b text-left text-slate-500">
                          <th className="pb-1 font-medium">Descrição</th>
                          <th className="pb-1 font-medium">Marca / Modelo</th>
                          <th className="pb-1 font-medium text-right">Valor unit.</th>
                          <th className="pb-1 font-medium text-right">Qtd.</th>
                          <th className="pb-1 font-medium text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.itensVendidos.map((item, i) => (
                          <tr key={i} className="border-b border-slate-100 hover:bg-slate-50">
                            <td className="py-1.5 pr-3 max-w-[260px]"><p className="line-clamp-2 text-slate-800">{item.descricao}</p></td>
                            <td className="py-1.5 pr-3 whitespace-nowrap">
                              {item.marca && <span className="inline-block bg-blue-50 text-blue-700 text-[10px] font-medium px-1.5 py-0.5 rounded mr-1">{item.marca}</span>}
                              {item.modelo && <span className="text-[11px] font-mono text-slate-600">{item.modelo}</span>}
                              {!item.marca && !item.modelo && <span className="text-slate-400">—</span>}
                            </td>
                            <td className="py-1.5 text-right text-slate-700 whitespace-nowrap">{fmtCurrency(item.valorUnitario)}</td>
                            <td className="py-1.5 text-right text-slate-600">{item.quantidadeTotal.toLocaleString("pt-BR")}</td>
                            <td className="py-1.5 text-right font-medium text-green-700 whitespace-nowrap">{fmtCurrency(item.valorTotal)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {d.licitacoesRecentes.length > 0 && (
                <div>
                  <h3 className="font-semibold mb-2">Licitações Recentes ({d.licitacoesRecentes.length})</h3>
                  <div className="space-y-2">
                    {d.licitacoesRecentes.map((l, i) => (
                      <div key={i} className="p-3 border rounded-lg hover:bg-slate-50 transition-colors">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate">{l.orgao}</p>
                            {l.objeto && <p className="text-xs text-slate-500 line-clamp-2">{l.objeto}</p>}
                          </div>
                          <div className="text-right shrink-0">
                            {l.valor > 0 && <p className="text-sm font-bold text-green-700">{fmtCurrency(l.valor)}</p>}
                            {l.data && <p className="text-[10px] text-slate-400">{fmtDate(l.data.split("T")[0])}</p>}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-[10px] bg-slate-100 px-2 py-0.5 rounded">{l.uf}</span>
                          {l.modalidade && <span className="text-[10px] bg-slate-100 px-2 py-0.5 rounded">{l.modalidade}</span>}
                          {l.pncpUrl && (
                            <a href={l.pncpUrl} target="_blank" rel="noopener noreferrer" className="ml-auto text-xs text-blue-600 hover:underline flex items-center gap-1">
                              PNCP <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {d.redFlags?.length > 0 && (
                <div>
                  <h3 className="font-semibold mb-2 flex items-center gap-2">🚨 Red Flags Automáticos</h3>
                  <div className="space-y-2">
                    {d.redFlags.map((f, i) => (
                      <div key={i} className={`p-3 rounded-lg border text-sm flex gap-3 ${f.nivel === "critico" ? "bg-red-50 border-red-300 text-red-800" : f.nivel === "alto" ? "bg-orange-50 border-orange-300 text-orange-800" : f.nivel === "medio" ? "bg-amber-50 border-amber-300 text-amber-800" : "bg-slate-50 border-slate-200 text-slate-700"}`}>
                        <span className="shrink-0 font-bold text-xs mt-0.5 uppercase">{f.nivel === "critico" ? "🔴" : f.nivel === "alto" ? "🟠" : "🟡"} {f.categoria}</span>
                        <span>{f.descricao}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {d.sancoes?.length > 0 && (
                <div>
                  <h3 className="font-semibold mb-2 text-red-700 flex items-center gap-2">⛔ Sanções CEIS/CNEP</h3>
                  <div className="space-y-2">
                    {d.sancoes.map((s, i) => (
                      <div key={i} className="p-3 border border-red-300 bg-red-50 rounded-lg text-sm">
                        <div className="flex gap-2 font-bold text-red-800"><span>{s.fonte}</span><span>·</span><span>{s.tipo}</span></div>
                        <p className="text-red-700 text-xs mt-1">Órgão: {s.orgao} · Início: {s.dataInicio}{s.dataFim ? ` · Fim: ${s.dataFim}` : " · ⚠️ SEM DATA FIM"}</p>
                        {s.fundamentacao && <p className="text-red-500 text-[10px] mt-0.5">{s.fundamentacao}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {d.incentivosFiscais && (
                <div>
                  <h3 className="font-semibold mb-2 flex items-center gap-2">🏦 Regime Tributário &amp; Incentivos Fiscais</h3>
                  <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-lg space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-indigo-700 uppercase">Regime estimado</span>
                      <span className="px-2 py-0.5 bg-indigo-100 text-indigo-800 text-xs rounded font-semibold">{d.incentivosFiscais.regime}</span>
                    </div>
                    {d.incentivosFiscais.incentivos.map((inc, i) => (
                      <p key={i} className="text-xs text-indigo-900 flex gap-2"><span>✓</span>{inc}</p>
                    ))}
                    <p className="text-[10px] text-indigo-500">{d.incentivosFiscais.observacao}</p>
                  </div>
                </div>
              )}

              {d.vantagemCompetitiva && (
                <div>
                  <h3 className="font-semibold mb-2 flex items-center gap-2">⚖️ Por que consegue preço menor em {d.vantagemCompetitiva.ufAlvo}?</h3>
                  <div className={`p-4 rounded-lg border space-y-3 ${d.vantagemCompetitiva.temVantagem ? "bg-amber-50 border-amber-200" : "bg-slate-50 border-slate-200"}`}>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="p-2 bg-white rounded border">
                        <p className="text-[10px] text-slate-500">Carga empresa ({d.vantagemCompetitiva.ufEmpresa})</p>
                        <p className="font-bold text-green-700">{d.vantagemCompetitiva.cargaEmpresaEstimada}</p>
                      </div>
                      <div className="p-2 bg-white rounded border">
                        <p className="text-[10px] text-slate-500">Carga local ({d.vantagemCompetitiva.ufAlvo})</p>
                        <p className="font-bold text-red-700">{d.vantagemCompetitiva.cargaLocalEstimada}</p>
                      </div>
                      <div className="p-2 bg-white rounded border">
                        <p className="text-[10px] text-slate-500">Saldo líquido</p>
                        <p className={`font-bold ${d.vantagemCompetitiva.saldoVantagemPct > 0 ? "text-orange-700" : "text-slate-600"}`}>
                          {d.vantagemCompetitiva.saldoVantagemPct > 0 ? `+${d.vantagemCompetitiva.saldoVantagemPct}%` : "Sem vantagem"}
                        </p>
                      </div>
                    </div>
                    {d.vantagemCompetitiva.explicacao.map((e, i) => (
                      <p key={i} className="text-xs text-amber-900 flex gap-2"><span>→</span>{e}</p>
                    ))}
                    <p className="text-xs font-semibold text-amber-800 border-t border-amber-200 pt-2">{d.vantagemCompetitiva.recomendacao}</p>
                  </div>
                </div>
              )}

              {d.vinculosGoverno?.length > 0 ? (
                <div>
                  <h3 className="font-semibold mb-2 text-red-700 flex items-center gap-2">🏛️ Sócios × Servidores Públicos Federais</h3>
                  <div className="space-y-3">
                    {d.vinculosGoverno.map((v, i) => (
                      <div key={i} className="p-3 border border-red-300 bg-red-50 rounded-lg">
                        <p className="font-semibold text-red-800 text-sm">⚠️ {v.socio} {v.qualificacao ? `(${v.qualificacao})` : ""}</p>
                        {v.matches.map((m, j) => (
                          <div key={j} className="mt-1 pl-3 border-l-2 border-red-300 text-xs text-red-700">
                            <p><strong>{m.nome}</strong> · {m.cargo}</p>
                            <p>{m.orgao} · {m.situacao}</p>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              ) : d.notaTransparencia && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-500 flex gap-2">
                  <span>🔑</span><span>{d.notaTransparencia}</span>
                </div>
              )}

              {d.empresasFamiliares?.length > 0 && (
                <div>
                  <h3 className="font-semibold mb-2 flex items-center gap-2">👨‍👩‍👧 Rede Familiar (mesmo sobrenome)</h3>
                  <div className="space-y-2">
                    {d.empresasFamiliares.map((ef, i) => (
                      <div key={i} className="p-3 border border-amber-200 bg-amber-50 rounded-lg">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-bold text-slate-800 text-sm">{ef.razaoSocial}</p>
                            <p className="text-xs font-mono text-slate-500">{ef.cnpjFormatado}</p>
                          </div>
                          <div className="text-right text-xs shrink-0">
                            <p className="font-bold text-amber-700">{fmtCurrency(ef.valorTotal)}</p>
                            <p className="text-slate-500">{ef.totalContratos} contrato(s)</p>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {ef.municipio && <span className="text-xs bg-white border px-2 py-0.5 rounded">📍 {ef.municipio}/{ef.uf}</span>}
                          {ef.abertura && <span className="text-xs bg-white border px-2 py-0.5 rounded">📅 {ef.abertura}</span>}
                          {ef.simplesNacional && <span className="text-xs bg-emerald-50 border border-emerald-200 text-emerald-700 px-2 py-0.5 rounded">Simples</span>}
                        </div>
                        {ef.socios.length > 0 && (
                          <p className="text-xs text-slate-600 mt-1">Sócios: {ef.socios.map((s) => s.nome).join(", ")}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {d.fornecedoresDoConcorrente && d.fornecedoresDoConcorrente.fornecedores.length > 0 && (
                <div>
                  <h3 className="font-semibold mb-2 flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-purple-500" />
                    Fornecedores do Concorrente ({d.fornecedoresDoConcorrente.fornecedores.length})
                  </h3>
                  <p className="text-xs text-slate-500 mb-2">
                    Compras públicas onde o concorrente foi órgão comprador · {d.fornecedoresDoConcorrente.totalCompras} licitações analisadas
                  </p>
                  <div className="border rounded-lg overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-purple-50 text-purple-700">
                        <tr>
                          <th className="text-left px-3 py-2 font-semibold">Fornecedor</th>
                          <th className="text-right px-3 py-2 font-semibold">Contratos</th>
                          <th className="text-right px-3 py-2 font-semibold">Valor Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {d.fornecedoresDoConcorrente.fornecedores.map((f, i) => (
                          <tr key={i} className="hover:bg-slate-50">
                            <td className="px-3 py-2">
                              <p className="font-medium text-slate-800">{f.nome}</p>
                              {f.cnpj && <p className="text-[10px] text-slate-400 font-mono">{f.cnpj.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5")}</p>}
                            </td>
                            <td className="px-3 py-2 text-right font-bold text-slate-700">{f.totalContratos}</td>
                            <td className="px-3 py-2 text-right font-bold text-green-700">{fmtCurrency(f.valorTotal)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <p className="text-[10px] text-slate-400 text-right">{(d.tempoAnaliseMs / 1000).toFixed(1)}s · PNCP + COMEX STAT</p>
            </div>
          );
        })()}
      </CardContent>
    </Card>
  );
}

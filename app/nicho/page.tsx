"use client";

/**
 * /nicho — Raio-X do Nicho (prospecção)
 *
 * Digita CNAE, CNPJ ou segmento + UF/cidade e recebe o panorama do mercado
 * público daquela região: quanto o governo compra, quem compra, quem vende
 * hoje e quais licitações estão abertas. Feito pra mostrar ao prospect.
 */

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Search, Loader2, MapPin, Building2, Users, DollarSign,
  ShoppingCart, CalendarDays, ExternalLink, FileText,
} from "lucide-react";

const BR_UFS = ["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"];

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const BRLk = (v: number) =>
  v >= 1_000_000 ? `R$ ${(v / 1_000_000).toFixed(1).replace(".", ",")}M` :
  v >= 1_000 ? `R$ ${(v / 1_000).toFixed(0)}k` : BRL.format(v);
const fmt = (v: number | null | undefined) => (v == null ? "—" : BRL.format(v));

interface NichoOrgao { nome: string; municipio: string | null; uf: string | null; compras: number; valorTotal: number; ultimaCompra: string | null }
interface NichoFornecedor { cnpj: string | null; nome: string | null; cnae: string | null; vitorias: number; valorTotal: number; ufs: string[] }
interface NichoProduto { descricao: string; unidade: string | null; amostras: number; minimo: number; mediana: number; maximo: number }
interface NichoMes { mes: string; contratos: number; valorTotal: number }
interface NichoAberta { id: string; objeto: string; orgaoNome: string; municipio: string | null; uf: string | null; valorEstimado: number | null; dataEncerramento: string | null; modalidade: string | null }
interface NichoPcaItem { descricao: string; valorTotal: number; dataDesejada: string | null; quantidade: number | null; unidade: string | null; categoria: string | null }
interface NichoPcaOrgao { orgaoNome: string; orgaoCnpj: string; pcaUrl: string; totalPlanejado: number; itens: NichoPcaItem[] }
interface NichoProspecto { cnpj: string; razaoSocial: string | null; nomeFantasia: string | null; uf: string | null; municipio: string | null; cnae: string | null; cnaeDescricao: string | null }
interface NichoPublicacao { objeto: string; orgaoNome: string; municipio: string | null; uf: string | null; valorEstimado: number | null; dataPublicacao: string | null; encerramento: string | null; modalidade: string | null; url: string | null; naCidade: boolean }
interface NichoResult {
  query: string; modo: "CNAE" | "CNPJ" | "TEXTO"; uf: string | null; cidade: string | null; meses: number;
  prospecto: NichoProspecto | null;
  resumo: { contratos: number; valorTotal: number; ticketMedio: number; orgaos: number; fornecedores: number };
  orgaos: NichoOrgao[]; fornecedores: NichoFornecedor[]; produtos: NichoProduto[];
  porMes: NichoMes[]; abertas: NichoAberta[]; pca: NichoPcaOrgao[];
  licitacoes: { total: number; valorTotal: number; naCidade: number; itens: NichoPublicacao[] };
  cobertura: { contratosCache: number; publicacoesPncp: number };
}

function Faixa({ min, med, max }: { min: number; med: number; max: number }) {
  const pos = max > min ? ((med - min) / (max - min)) * 100 : 50;
  return (
    <div className="flex items-center gap-2">
      <span className="text-[11px] font-semibold text-emerald-700 whitespace-nowrap">{fmt(min)}</span>
      <div className="relative flex-1 h-1.5 bg-slate-200 rounded-full min-w-[60px]">
        <div className="absolute w-3 h-3 bg-purple-600 rounded-full border-2 border-white shadow -top-[3px]"
             style={{ left: `calc(${pos}% - 6px)` }} />
      </div>
      <span className="text-[11px] font-semibold text-red-600 whitespace-nowrap">{fmt(max)}</span>
    </div>
  );
}

export default function NichoPage() {
  const [q, setQ] = useState("");
  const [uf, setUf] = useState("");
  const [cidade, setCidade] = useState("");
  const [meses, setMeses] = useState("12");
  const [busca, setBusca] = useState<{ q: string; uf: string; cidade: string; meses: string } | null>(null);

  const { data, isFetching } = useQuery<NichoResult>({
    queryKey: ["nicho", busca],
    enabled: !!busca && busca.q.trim().length >= 3,
    queryFn: () =>
      fetch(`/api/nicho?q=${encodeURIComponent(busca!.q)}&uf=${busca!.uf}&cidade=${encodeURIComponent(busca!.cidade)}&meses=${busca!.meses}`)
        .then((r) => r.json()),
    staleTime: 60_000,
  });

  const buscar = () => { if (q.trim().length >= 3) setBusca({ q: q.trim(), uf, cidade: cidade.trim(), meses }); };
  const maxMes = data ? Math.max(...data.porMes.map((m) => m.valorTotal), 1) : 1;

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-4">
      <PageHeader
        title="Raio-X do Nicho"
        subtitle="Quanto o governo da região compra de um segmento — prospecção com dados reais do PNCP."
      />

      {/* Busca */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-wrap gap-2">
            <Input
              placeholder="CNAE (47.44-0), CNPJ ou segmento — ex.: material de construção"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && buscar()}
              className="flex-1 min-w-[260px] h-10"
            />
            <select value={uf} onChange={(e) => setUf(e.target.value)}
              className="text-sm border rounded px-2 h-10 bg-white text-gray-700">
              <option value="">Todas as UFs</option>
              {BR_UFS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
            <Input placeholder="Cidade (opcional)" value={cidade} onChange={(e) => setCidade(e.target.value)}
              className="w-44 h-10" />
            <select value={meses} onChange={(e) => setMeses(e.target.value)}
              className="text-sm border rounded px-2 h-10 bg-white text-gray-700">
              {[6, 12, 24, 36].map((m) => <option key={m} value={m}>Últimos {m} meses</option>)}
            </select>
            <Button onClick={buscar} disabled={isFetching || q.trim().length < 3} className="gap-2 h-10">
              {isFetching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              Analisar
            </Button>
          </div>
        </CardContent>
      </Card>

      {isFetching && (
        <p className="text-sm text-gray-500 flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Analisando o nicho no cache PNCP...
        </p>
      )}

      {data && !isFetching && (
        <>
          {/* Prospect resolvido (modo CNPJ) */}
          {data.prospecto && (
            <Card className="border-blue-200 bg-blue-50/50">
              <CardContent className="p-4 flex flex-wrap items-center gap-x-6 gap-y-1">
                <div>
                  <div className="font-semibold text-gray-800">
                    {data.prospecto.nomeFantasia ?? data.prospecto.razaoSocial ?? data.prospecto.cnpj}
                  </div>
                  <div className="text-xs text-gray-500">
                    {data.prospecto.municipio ?? "—"}/{data.prospecto.uf ?? "—"}
                    {data.prospecto.cnae && <> · CNAE {data.prospecto.cnae}</>}
                    {data.prospecto.cnaeDescricao && <> — {data.prospecto.cnaeDescricao}</>}
                  </div>
                </div>
                <Badge className="bg-blue-100 text-blue-700 border-blue-200 border text-xs">
                  Analisando o nicho dele na região dele
                </Badge>
              </CardContent>
            </Card>
          )}

          {/* Resumo */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { icon: DollarSign, label: "Mercado no período", value: BRLk(data.resumo.valorTotal) },
              { icon: ShoppingCart, label: "Contratos/atas", value: String(data.resumo.contratos) },
              { icon: CalendarDays, label: "Ticket médio", value: BRLk(data.resumo.ticketMedio) },
              { icon: Building2, label: "Órgãos compradores", value: String(data.resumo.orgaos) },
              { icon: Users, label: "Fornecedores vendendo", value: String(data.resumo.fornecedores) },
            ].map((c) => (
              <Card key={c.label}>
                <CardContent className="p-3">
                  <c.icon className="w-4 h-4 text-purple-600 mb-1" />
                  <div className="text-lg font-bold text-gray-800">{c.value}</div>
                  <div className="text-[11px] text-gray-500">{c.label}</div>
                </CardContent>
              </Card>
            ))}
          </div>

          {data.resumo.contratos === 0 && (
            <Card><CardContent className="p-5 text-sm text-gray-500">
              Nenhum contrato encontrado para "{data.query}" ({data.modo}) no recorte.
              Tente um termo mais genérico, outra UF ou janela maior.
            </CardContent></Card>
          )}

          {data.resumo.contratos > 0 && (
            <Card className="border-purple-200 bg-purple-50/50">
              <CardContent className="p-4 text-sm text-gray-700">
                <strong>Pitch do prospect:</strong> nos últimos {data.meses} meses, o governo
                {data.uf ? ` de ${data.uf}` : ""} fechou <strong>{data.resumo.contratos}</strong> contratos
                desse nicho totalizando <strong>{BRL.format(data.resumo.valorTotal)}</strong> —
                divididos entre {data.resumo.fornecedores} fornecedores. Se o seu negócio não está aqui,
                alguém está vendendo no seu lugar.
              </CardContent>
            </Card>
          )}

          {/* Licitações publicadas na região — fonte viva do PNCP, cobre tudo
              que foi publicado na UF (não só o que virou contrato assinado) */}
          {data.licitacoes.total > 0 && (
            <Card className="border-blue-200">
              <CardContent className="p-4">
                <h3 className="font-semibold text-gray-800 text-sm mb-1 flex items-center gap-2 flex-wrap">
                  <FileText className="w-4 h-4 text-blue-600" />
                  Licitações publicadas em {data.uf} no nicho
                  <Badge className="bg-blue-100 text-blue-700 border-blue-200 border text-[10px]">
                    {data.licitacoes.total} no período
                  </Badge>
                  {data.licitacoes.naCidade > 0 && (
                    <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 border text-[10px]">
                      {data.licitacoes.naCidade} em {data.cidade}
                    </Badge>
                  )}
                </h3>
                <p className="text-[11px] text-gray-400 mb-3">
                  Tudo que foi publicado no PNCP — não só o que virou contrato.{" "}
                  {data.cobertura.contratosCache === 0 &&
                    "O cache de contratos assinados ainda não cobre esta região."}
                </p>
                <div className="space-y-1.5 max-h-96 overflow-y-auto">
                  {data.licitacoes.itens.map((p, i) => {
                    const aberta = p.encerramento && new Date(p.encerramento) > new Date();
                    return (
                      <div key={i} className={`border rounded-lg p-2.5 text-xs ${p.naCidade ? "border-emerald-300 bg-emerald-50/40" : ""}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            {p.url ? (
                              <a href={p.url} target="_blank" rel="noreferrer"
                                 className="font-medium text-blue-700 hover:underline line-clamp-2">
                                {p.objeto}
                              </a>
                            ) : (
                              <div className="font-medium text-gray-700 line-clamp-2">{p.objeto}</div>
                            )}
                            <div className="text-gray-500 mt-0.5 flex items-center gap-1">
                              <MapPin className="w-3 h-3 shrink-0" />
                              {p.orgaoNome} · {p.municipio ?? "—"}/{p.uf ?? "—"}
                              {p.dataPublicacao && <> · {new Date(p.dataPublicacao).toLocaleDateString("pt-BR")}</>}
                            </div>
                          </div>
                          <div className="shrink-0 flex flex-col items-end gap-1">
                            {p.valorEstimado != null && (
                              <span className="font-bold text-emerald-700">{BRLk(p.valorEstimado)}</span>
                            )}
                            {aberta && (
                              <Badge className="text-[9px] bg-amber-100 text-amber-700 border-amber-200 border">
                                aberta até {new Date(p.encerramento!).toLocaleDateString("pt-BR")}
                              </Badge>
                            )}
                          </div>
                        </div>
                        {p.modalidade && (
                          <Badge className="text-[9px] bg-gray-100 text-gray-600 border-gray-200 border mt-1">{p.modalidade}</Badge>
                        )}
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Quem compra */}
            <Card>
              <CardContent className="p-4">
                <h3 className="font-semibold text-gray-800 text-sm mb-3 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-emerald-600" /> Quem compra (top órgãos)
                </h3>
                {data.orgaos.length === 0 ? (
                  <p className="text-xs text-gray-400 italic">Sem órgãos no recorte.</p>
                ) : (
                  <div className="space-y-2">
                    {data.orgaos.map((o, i) => (
                      <div key={i} className="flex items-center justify-between gap-2 border-b last:border-0 pb-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-gray-700 truncate">{o.nome}</div>
                          <div className="text-gray-400 flex items-center gap-1">
                            <MapPin className="w-3 h-3" />{o.municipio ?? "—"}/{o.uf ?? "—"}
                            {o.ultimaCompra && <> · última {new Date(o.ultimaCompra).toLocaleDateString("pt-BR")}</>}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-bold text-emerald-700">{BRLk(o.valorTotal)}</div>
                          <div className="text-gray-400">{o.compras} compra{o.compras !== 1 ? "s" : ""}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Quem vende */}
            <Card>
              <CardContent className="p-4">
                <h3 className="font-semibold text-gray-800 text-sm mb-3 flex items-center gap-2">
                  <Users className="w-4 h-4 text-red-500" /> Quem vende hoje (concorrência)
                </h3>
                {data.fornecedores.length === 0 ? (
                  <p className="text-xs text-gray-400 italic">Sem fornecedores identificados.</p>
                ) : (
                  <div className="space-y-2">
                    {data.fornecedores.map((f, i) => (
                      <div key={f.cnpj ?? i} className="flex items-center justify-between gap-2 border-b last:border-0 pb-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-gray-700 truncate">{f.nome ?? f.cnpj}</div>
                          <div className="text-gray-400">
                            {f.ufs.join(", ")}{f.cnae ? ` · CNAE ${f.cnae}` : ""}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-bold text-red-600">{BRLk(f.valorTotal)}</div>
                          <div className="text-gray-400">{f.vitorias} vitória{f.vitorias !== 1 ? "s" : ""}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* PCA — próximas compras planejadas */}
          {data.pca.length > 0 && (
            <Card className="border-amber-200">
              <CardContent className="p-4">
                <h3 className="font-semibold text-gray-800 text-sm mb-1 flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-amber-600" /> Próximas compras planejadas (PCA {new Date().getFullYear()})
                </h3>
                <p className="text-[11px] text-gray-400 mb-3">
                  O que os órgãos da região já declararam que vão comprar — antes do edital existir.
                </p>
                <div className="space-y-4">
                  {data.pca.map((p) => (
                    <div key={p.orgaoCnpj}>
                      <div className="flex items-baseline justify-between gap-2 mb-1.5">
                        <a href={p.pcaUrl} target="_blank" rel="noreferrer"
                           className="text-sm font-medium text-blue-700 hover:underline truncate">
                          {p.orgaoNome}
                        </a>
                        <span className="text-xs font-bold text-amber-700 whitespace-nowrap">
                          {BRLk(p.totalPlanejado)} planejado
                        </span>
                      </div>
                      <div className="space-y-1">
                        {p.itens.map((i, j) => (
                          <div key={j} className="flex items-center justify-between gap-3 text-xs border-b border-dashed last:border-0 pb-1">
                            <div className="min-w-0 text-gray-700 truncate" title={i.descricao}>
                              {i.descricao}
                              {i.quantidade != null && <span className="text-gray-400"> · {i.quantidade} {i.unidade ?? ""}</span>}
                            </div>
                            <div className="shrink-0 text-right">
                              <span className="font-semibold text-gray-800">{fmt(i.valorTotal)}</span>
                              {i.dataDesejada && (
                                <span className="text-gray-400 ml-2">{new Date(i.dataDesejada).toLocaleDateString("pt-BR")}</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Produtos / faixas de preço */}
          {data.produtos.length > 0 && (
            <Card>
              <CardContent className="p-4">
                <h3 className="font-semibold text-gray-800 text-sm mb-3">Preços praticados por produto</h3>
                <div className="space-y-3">
                  {data.produtos.map((p, i) => (
                    <div key={i} className="grid grid-cols-[1fr_2fr] items-center gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="text-gray-700 truncate" title={p.descricao}>{p.descricao}</div>
                        <div className="text-gray-400">{p.amostras} amostra{p.amostras !== 1 ? "s" : ""}{p.unidade ? ` · ${p.unidade}` : ""}</div>
                      </div>
                      <Faixa min={p.minimo} med={p.mediana} max={p.maximo} />
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Sazonalidade */}
            {data.porMes.length > 0 && (
              <Card>
                <CardContent className="p-4">
                  <h3 className="font-semibold text-gray-800 text-sm mb-3">Volume por mês</h3>
                  <div className="flex items-end gap-1 h-28">
                    {data.porMes.map((m) => (
                      <div key={m.mes} className="flex-1 flex flex-col items-center gap-1">
                        <div className="w-full bg-purple-200 rounded-t" title={`${m.mes}: ${BRLk(m.valorTotal)} (${m.contratos})`}
                          style={{ height: `${Math.max(4, (m.valorTotal / maxMes) * 100)}%` }} />
                        <span className="text-[9px] text-gray-400">{m.mes.slice(5)}/{m.mes.slice(2, 4)}</span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Licitações abertas */}
            <Card>
              <CardContent className="p-4">
                <h3 className="font-semibold text-gray-800 text-sm mb-3 flex items-center gap-2">
                  <ExternalLink className="w-4 h-4 text-blue-600" /> Abertas agora
                </h3>
                {data.abertas.length === 0 ? (
                  <p className="text-xs text-gray-400 italic">Nenhuma licitação aberta casada com o nicho agora.</p>
                ) : (
                  <div className="space-y-2">
                    {data.abertas.map((a) => (
                      <div key={a.id} className="border rounded-lg p-2.5 text-xs">
                        <div className="font-medium text-gray-700 line-clamp-2">{a.objeto}</div>
                        <div className="text-gray-500 mt-0.5">
                          {a.orgaoNome} · {a.municipio ?? "—"}/{a.uf ?? "—"}
                        </div>
                        <div className="flex gap-2 mt-1">
                          {a.modalidade && <Badge className="text-[10px] bg-blue-50 text-blue-700 border-blue-200 border">{a.modalidade}</Badge>}
                          {a.valorEstimado != null && <Badge className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 border">{BRLk(a.valorEstimado)}</Badge>}
                          {a.dataEncerramento && (
                            <Badge className="text-[10px] bg-amber-50 text-amber-700 border-amber-200 border">
                              encerra {new Date(a.dataEncerramento).toLocaleDateString("pt-BR")}
                            </Badge>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

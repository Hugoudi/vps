"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Search as SearchIcon, Loader2, ExternalLink, MapPin, Building2, Calendar, DollarSign, FileText, TrendingUp, Database } from "lucide-react";

interface CatalogResult {
  id: string;
  externalId: string;
  fonte: string;
  tipo: string;
  orgaoNome: string;
  uf: string | null;
  municipio: string | null;
  numeroEdital: string | null;
  objeto: string;
  modalidade: string | null;
  valorEstimado: number | null;
  dataPublicacao: string | null;
  dataEncerramentoProposta: string | null;
  urlEdital: string | null;
  urlPortal: string | null;
  situacao: string | null;
  scoreRelevancia: number;
  tags: string[];
  fornecedorNome: string | null;
  fornecedorCnpj: string | null;
  numeroContrato: string | null;
  dataVigenciaInicio: string | null;
  dataVigenciaFim: string | null;
}

interface CatalogStats {
  total: number;
  abertas: number;
  porTipo: Record<string, number>;
  porFonte: Record<string, number>;
  porUf: Record<string, number>;
  ultimaColeta: string | null;
}

interface SearchResponse {
  ok: boolean;
  results: CatalogResult[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  stats?: CatalogStats;
}

const FONTES_LABELS: Record<string, string> = {
  BLL: "BLL Compras",
  LICITACOES_E: "Licitações-e (BB)",
  PORTAL_COMPRAS: "Portal de Compras",
  LICITANET: "Licitanet",
  TCE_SP: "TCE-SP",
  TCE_MG: "Compras MG",
  TCE_BA: "TCE-BA",
  TCE_GO: "TCE-GO",
  COMPRASNET_BA: "Comprasnet BA",
  DOU: "Diário Oficial da União",
  PNCP: "PNCP",
  DIARIO_OFICIAL: "Diário Oficial",
  TRANSPARENCIA_MUN: "Transparência Municipal",
};

const UFS = ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"];

const MODALIDADES = ["Pregão - Eletrônico", "Pregão", "Concorrência", "Tomada de Preços", "Convite", "Dispensa de Licitação", "Inexigibilidade", "Credenciamento", "Aviso de Licitação"];

export default function BuscadorCatalogPage() {
  const [tipo, setTipo] = useState<string>("LICITACAO");
  const [query, setQuery] = useState("");
  const [uf, setUf] = useState<string>("");
  const [modalidade, setModalidade] = useState<string>("");
  const [fonte, setFonte] = useState<string>("");
  const [fornecedor, setFornecedor] = useState<string>("");
  const [apenasAbertas, setApenasAbertas] = useState(true);
  const [valorMin, setValorMin] = useState("");
  const [valorMax, setValorMax] = useState("");
  const [sortBy, setSortBy] = useState<string>("dataPublicacao");

  const [results, setResults] = useState<CatalogResult[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [stats, setStats] = useState<CatalogStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingFornecedor, setLoadingFornecedor] = useState(false);
  const [searched, setSearched] = useState(false);

  const pageSize = 50;

  const search = useCallback(async (pageNum: number = 1) => {
    setLoading(true);
    setSearched(true);

    const params = new URLSearchParams();
    if (tipo) params.set("tipo", tipo);
    if (query) params.set("q", query);
    if (uf) params.set("uf", uf);
    if (modalidade) params.set("modalidade", modalidade);
    if (fonte) params.set("fonte", fonte);
    if (fornecedor) params.set("fornecedor", fornecedor);
    if (apenasAbertas) params.set("apenasAbertas", "1");
    if (valorMin) params.set("valorMin", valorMin);
    if (valorMax) params.set("valorMax", valorMax);
    params.set("page", String(pageNum));
    params.set("pageSize", String(pageSize));
    params.set("sortBy", sortBy);

    try {
      const res = await fetch(`/api/catalog/search?${params}`);
      const data: SearchResponse = await res.json();

      if (data.ok) {
        setResults(data.results);
        setTotal(data.total);
        setPage(data.page);
        setTotalPages(data.totalPages);
        if (data.stats) setStats(data.stats);
      }
    } catch (err) {
      console.error("Erro na busca:", err);
    } finally {
      setLoading(false);
    }
  }, [tipo, query, uf, modalidade, fonte, fornecedor, apenasAbertas, valorMin, valorMax, sortBy]);

  // Carrega stats iniciais
  useEffect(() => {
    fetch("/api/catalog/stats")
      .then((r) => r.json())
      .then((data) => {
        if (data.ok) setStats(data.stats);
      })
      .catch(() => {});

    // Carrega últimas licitações abertas
    search(1);
  }, [search]);

  const handleSearch = () => {
    setPage(1);
    search(1);
  };

  // Busca instantânea por CNPJ de fornecedor no PNCP
  const handleBuscarFornecedor = async () => {
    const cnpj = fornecedor.replace(/\D/g, "");
    if (cnpj.length !== 14) {
      alert("Digite um CNPJ válido com 14 dígitos");
      return;
    }

    setLoadingFornecedor(true);
    try {
      // Chama a API que busca no PNCP por niFornecedor e ingesta no catálogo
      const res = await fetch(`/api/catalog/fornecedor?cnpj=${cnpj}&tipo=${tipo}`);
      const data = await res.json();

      if (data.ok) {
        // Atualiza resultados com o que veio do PNCP
        if (tipo === "ATA" && data.atas) {
          setResults(data.atas.results);
          setTotal(data.atas.total);
          setTotalPages(data.atas.totalPages);
        } else if (data.empenhos) {
          setResults(data.empenhos.results);
          setTotal(data.empenhos.total);
          setTotalPages(data.empenhos.totalPages);
        }
        setSearched(true);
        // Recarrega stats
        fetch("/api/catalog/stats")
          .then((r) => r.json())
          .then((d) => { if (d.ok) setStats(d.stats); })
          .catch(() => {});
      }
    } catch (err) {
      console.error("Erro na busca por fornecedor:", err);
    } finally {
      setLoadingFornecedor(false);
    }
  };

  const formatCurrency = (value: number | null) => {
    if (!value) return "—";
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
  };

  const formatDate = (date: string | null) => {
    if (!date) return "—";
    return new Date(date).toLocaleDateString("pt-BR");
  };

  const getFonteLabel = (fonte: string) => FONTES_LABELS[fonte] || fonte;

  const getFonteColor = (fonte: string) => {
    const colors: Record<string, string> = {
      BLL: "bg-blue-100 text-blue-700",
      PNCP: "bg-emerald-100 text-emerald-700",
      DOU: "bg-red-100 text-red-700",
      TCE_SP: "bg-fuchsia-100 text-fuchsia-700",
      TCE_MG: "bg-rose-100 text-rose-700",
      TCE_BA: "bg-amber-100 text-amber-700",
      TCE_GO: "bg-lime-100 text-lime-700",
      COMPRASNET_BA: "bg-emerald-100 text-emerald-700",
      LICITACOES_E: "bg-sky-100 text-sky-700",
      LICITANET: "bg-indigo-100 text-indigo-700",
      PORTAL_COMPRAS: "bg-yellow-100 text-yellow-700",
      DIARIO_OFICIAL: "bg-purple-100 text-purple-700",
      TRANSPARENCIA_MUN: "bg-zinc-100 text-zinc-700",
    };
    return colors[fonte] || "bg-slate-100 text-slate-700";
  };

  const isClosingSoon = (dataEnc: string | null) => {
    if (!dataEnc) return false;
    const days = (new Date(dataEnc).getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    return days >= 0 && days <= 7;
  };

  return (
    <div className="container mx-auto px-4 py-6 max-w-7xl">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <SearchIcon className="h-6 w-6" />
          Buscador de Licitações, Atas e Empenhos
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Busca instantânea em todas as fontes coletadas continuamente — todas as prefeituras e órgãos do Brasil
        </p>
      </div>

      {/* Abas de tipo */}
      <div className="flex gap-2 mb-4 border-b">
        {[
          { key: "LICITACAO", label: "Licitações", icon: FileText, count: stats?.porTipo?.LICITACAO },
          { key: "ATA", label: "Atas de Registro de Preços", icon: Database, count: stats?.porTipo?.ATA },
          { key: "EMPENHO", label: "Empenhos e Contratos", icon: DollarSign, count: stats?.porTipo?.EMPENHO },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = tipo === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => { setTipo(tab.key); setPage(1); }}
              className={`flex items-center gap-2 px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                active
                  ? "border-blue-600 text-blue-600"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
              {tab.count !== undefined && tab.count > 0 && (
                <Badge variant="secondary" className="ml-1 text-xs">
                  {tab.count.toLocaleString("pt-BR")}
                </Badge>
              )}
            </button>
          );
        })}
      </div>

      {/* Stats */}
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-xs text-muted-foreground">Total no catálogo</p>
                  <p className="text-lg font-bold">{stats.total.toLocaleString("pt-BR")}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-green-600" />
                <div>
                  <p className="text-xs text-muted-foreground">Abertas agora</p>
                  <p className="text-lg font-bold text-green-600">{stats.abertas.toLocaleString("pt-BR")}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-xs text-muted-foreground">Fontes ativas</p>
                  <p className="text-lg font-bold">{Object.keys(stats.porFonte).length}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-muted-foreground" />
                <div>
                  <p className="text-xs text-muted-foreground">UFs cobertas</p>
                  <p className="text-lg font-bold">{Object.keys(stats.porUf).length}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Filtros */}
      <Card className="mb-6">
        <CardContent className="p-4">
          <div className="space-y-3">
            {/* Busca principal */}
            <div className="flex gap-2">
              <Input
                placeholder={
                  tipo === "LICITACAO"
                    ? "Buscar por palavra-chave, órgão, objeto, número do edital..."
                    : tipo === "ATA"
                    ? "Buscar atas por órgão, objeto, número da ata..."
                    : "Buscar empenhos/contratos por órgão, fornecedor, objeto..."
                }
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                className="flex-1"
              />
              <Button onClick={handleSearch} disabled={loading}>
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <SearchIcon className="h-4 w-4" />}
                Buscar
              </Button>
            </div>

            {/* Filtro de fornecedor (só para ATA/EMPENHO) */}
            {(tipo === "ATA" || tipo === "EMPENHO") && (
              <div className="flex gap-2">
                <Input
                  placeholder="Digite o CNPJ do fornecedor para buscar atas e empenhos no PNCP..."
                  value={fornecedor}
                  onChange={(e) => setFornecedor(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                  className="flex-1"
                />
                <Button
                  onClick={handleBuscarFornecedor}
                  disabled={loadingFornecedor || !fornecedor}
                  variant="secondary"
                >
                  {loadingFornecedor ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Database className="h-4 w-4" />
                  )}
                  Buscar no PNCP
                </Button>
              </div>
            )}

            {/* Filtros secundários */}
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-2">
              <select
                value={uf}
                onChange={(e) => setUf(e.target.value)}
                className="flex h-[var(--input-height)] w-full rounded-md border border-[var(--app-border)] bg-white px-3 py-1.5 text-[13px] text-[var(--app-text)]"
              >
                <option value="">Todas UFs</option>
                {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>

              <select
                value={modalidade}
                onChange={(e) => setModalidade(e.target.value)}
                className="flex h-[var(--input-height)] w-full rounded-md border border-[var(--app-border)] bg-white px-3 py-1.5 text-[13px] text-[var(--app-text)]"
              >
                <option value="">Todas modalidades</option>
                {MODALIDADES.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>

              <select
                value={fonte}
                onChange={(e) => setFonte(e.target.value)}
                className="flex h-[var(--input-height)] w-full rounded-md border border-[var(--app-border)] bg-white px-3 py-1.5 text-[13px] text-[var(--app-text)]"
              >
                <option value="">Todas fontes</option>
                {Object.entries(FONTES_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="flex h-[var(--input-height)] w-full rounded-md border border-[var(--app-border)] bg-white px-3 py-1.5 text-[13px] text-[var(--app-text)]"
              >
                <option value="dataPublicacao">Data publicação</option>
                <option value="dataEncerramentoProposta">Data encerramento</option>
                <option value="valorEstimado">Valor estimado</option>
                <option value="relevancia">Relevância</option>
              </select>

              <Input
                placeholder="Valor mín (R$)"
                value={valorMin}
                onChange={(e) => setValorMin(e.target.value)}
                type="number"
              />
              <Input
                placeholder="Valor máx (R$)"
                value={valorMax}
                onChange={(e) => setValorMax(e.target.value)}
                type="number"
              />
            </div>

            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={apenasAbertas}
                  onChange={(e) => setApenasAbertas(e.target.checked)}
                  className="rounded"
                />
                Apenas abertas
              </label>
              {(query || uf || modalidade || fonte || valorMin || valorMax) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setQuery(""); setUf(""); setModalidade(""); setFonte("");
                    setValorMin(""); setValorMax(""); setApenasAbertas(true);
                    setSortBy("dataPublicacao");
                  }}
                >
                  Limpar filtros
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Resultados */}
      <div className="space-y-3">
        {loading ? (
          <div className="text-center py-12">
            <Loader2 className="h-8 w-8 animate-spin mx-auto text-muted-foreground" />
            <p className="text-sm text-muted-foreground mt-2">Buscando no catálogo...</p>
          </div>
        ) : results.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <p className="text-muted-foreground">
                {searched ? "Nenhuma licitação encontrada com esses filtros." : "Nenhuma licitação no catálogo ainda."}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                O catálogo é alimentado continuamente pelos crawlers. Aguarde a próxima coleta.
              </p>
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">
                {total.toLocaleString("pt-BR")} {tipo === "LICITACAO" ? "licitações" : tipo === "ATA" ? "atas" : "empenhos/contratos"} encontrados
                {totalPages > 1 && ` · Página ${page} de ${totalPages}`}
              </p>
            </div>

            {results.map((lic) => (
              <Card key={lic.id} className="hover:shadow-md transition-shadow">
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      {/* Header do card */}
                      <div className="flex items-center gap-2 mb-2 flex-wrap">
                        <Badge className={getFonteColor(lic.fonte)} variant="secondary">
                          {getFonteLabel(lic.fonte)}
                        </Badge>
                        {lic.modalidade && (
                          <Badge variant="outline">{lic.modalidade}</Badge>
                        )}
                        {lic.tipo === "ATA" && (
                          <Badge className="bg-indigo-100 text-indigo-700" variant="secondary">Ata de Registro de Preços</Badge>
                        )}
                        {lic.tipo === "EMPENHO" && (
                          <Badge className="bg-amber-100 text-amber-700" variant="secondary">Empenho</Badge>
                        )}
                        {lic.tipo === "CONTRATO" && (
                          <Badge className="bg-teal-100 text-teal-700" variant="secondary">Contrato</Badge>
                        )}
                        {lic.situacao === "ABERTA" && (
                          <Badge className="bg-green-100 text-green-700" variant="secondary">Aberta</Badge>
                        )}
                        {lic.situacao === "ATIVA" && (
                          <Badge className="bg-green-100 text-green-700" variant="secondary">Ativa</Badge>
                        )}
                        {lic.situacao === "VIGENTE" && (
                          <Badge className="bg-green-100 text-green-700" variant="secondary">Vigente</Badge>
                        )}
                        {isClosingSoon(lic.dataEncerramentoProposta) && (
                          <Badge className="bg-orange-100 text-orange-700" variant="secondary">Encerra em breve</Badge>
                        )}
                        {lic.uf && (
                          <Badge variant="outline" className="flex items-center gap-1">
                            <MapPin className="h-3 w-3" />{lic.uf}
                          </Badge>
                        )}
                      </div>

                      {/* Órgão */}
                      <p className="text-sm font-medium flex items-center gap-1 mb-1">
                        <Building2 className="h-3 w-3 text-muted-foreground" />
                        {lic.orgaoNome}
                      </p>

                      {/* Objeto */}
                      <p className="text-sm text-muted-foreground line-clamp-2 mb-2">
                        {lic.objeto}
                      </p>

                      {/* Fornecedor (ATA/EMPENHO) */}
                      {lic.fornecedorNome && (
                        <p className="text-sm font-medium flex items-center gap-1 mb-1 text-blue-700">
                          <Building2 className="h-3 w-3" />
                          Fornecedor: {lic.fornecedorNome}
                          {lic.fornecedorCnpj && (
                            <span className="text-xs text-muted-foreground ml-1">
                              ({lic.fornecedorCnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2}).*/, "$1.$2.$3/$4-$5")})
                            </span>
                          )}
                        </p>
                      )}

                      {/* Metadados */}
                      <div className="flex items-center gap-4 text-xs text-muted-foreground flex-wrap">
                        {lic.numeroEdital && (
                          <span className="flex items-center gap-1">
                            <FileText className="h-3 w-3" />
                            {lic.numeroEdital}
                          </span>
                        )}
                        {lic.numeroContrato && (
                          <span className="flex items-center gap-1">
                            <FileText className="h-3 w-3" />
                            {lic.tipo === "ATA" ? "Ata: " : "Contrato: "}{lic.numeroContrato}
                          </span>
                        )}
                        {lic.dataPublicacao && (
                          <span className="flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            Pub: {formatDate(lic.dataPublicacao)}
                          </span>
                        )}
                        {lic.dataEncerramentoProposta && (
                          <span className="flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            Encerra: {formatDate(lic.dataEncerramentoProposta)}
                          </span>
                        )}
                        {lic.dataVigenciaInicio && lic.dataVigenciaFim && (
                          <span className="flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            Vigência: {formatDate(lic.dataVigenciaInicio)} — {formatDate(lic.dataVigenciaFim)}
                          </span>
                        )}
                        {lic.valorEstimado && (
                          <span className="flex items-center gap-1">
                            <DollarSign className="h-3 w-3" />
                            {formatCurrency(lic.valorEstimado)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Ações */}
                    <div className="flex flex-col gap-1 shrink-0">
                      {lic.urlEdital && (
                        <a href={lic.urlEdital} target="_blank" rel="noopener noreferrer">
                          <Button variant="outline" size="sm" className="w-full">
                            <ExternalLink className="h-3 w-3 mr-1" />
                            Ver edital
                          </Button>
                        </a>
                      )}
                      {lic.urlPortal && (
                        <a href={lic.urlPortal} target="_blank" rel="noopener noreferrer">
                          <Button variant="ghost" size="sm" className="w-full text-xs">
                            Portal
                          </Button>
                        </a>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}

            {/* Paginação */}
            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 pt-4">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || loading}
                  onClick={() => search(page - 1)}
                >
                  Anterior
                </Button>
                <span className="text-sm text-muted-foreground px-3">
                  {page} / {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages || loading}
                  onClick={() => search(page + 1)}
                >
                  Próxima
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

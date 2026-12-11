"use client";

import { useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Globe,
  Plus,
  RefreshCw,
  CheckCircle,
  XCircle,
  Clock,
  AlertTriangle,
  Trash2,
  Edit,
  Search,
} from "lucide-react";

type PortalPlataforma =
  | "BLL"
  | "LICITANET"
  | "BETHA"
  | "BBMNET"
  | "COMPRASNET_SP"
  | "TCE_PR"
  | "TCE_RS"
  | "PORTAL_COMPRAS"
  | "LICITAR_DIGITAL"
  | "COMPRASNET"
  | "LICITACOES_E"
  | "TCE_SP"
  | "TCE_MG"
  | "TCE_BA"
  | "TCE_GO"
  | "COMPRAS_RS"
  | "TUDO_LICITA"
  | "PUBLICA"
  | "DOU"
  | "COMPRASNET_BA"
  | "TRANSPARENCIA_MUN"
  | "OUTROS";

type Portal = {
  id: string;
  plataforma: PortalPlataforma;
  nome: string;
  municipio: string | null;
  uf: string | null;
  baseUrl: string;
  isActive: boolean;
  lastScrapedAt: string | null;
  lastError: string | null;
  createdAt: string;
  _count?: { alertas: number };
};

type PortaisHealth = {
  workerUrl: string | null;
  workerOnline: boolean;
  workerError: string | null;
  stats: {
    totalPortais: number;
    portaisAtivos: number;
    portaisComErro: number;
    alertas24h: number;
    ultimoScan: string | null;
    ultimoScanPortal: string | null;
  };
};

const PLATAFORMA_LABELS: Record<PortalPlataforma, string> = {
  BLL: "BLL Compras",
  LICITANET: "Licitanet",
  BETHA: "Betha e-Compras",
  BBMNET: "BbmNet",
  COMPRASNET_SP: "ComprasNet SP",
  TCE_PR: "TCE-PR",
  TCE_RS: "TCE-RS",
  PORTAL_COMPRAS: "Portal de Compras",
  LICITAR_DIGITAL: "Licitar Digital",
  COMPRASNET: "ComprasNet Federal",
  LICITACOES_E: "Licitações-e (BB)",
  TCE_SP: "TCE-SP",
  TCE_MG: "TCE-MG",
  TCE_BA: "TCE-BA / Licon",
  TCE_GO: "TCE-GO",
  COMPRAS_RS: "Compras RS",
  TUDO_LICITA: "Tudo Licita",
  PUBLICA: "Pública (Softplan)",
  DOU: "Diário Oficial da União",
  COMPRASNET_BA: "Comprasnet BA",
  TRANSPARENCIA_MUN: "Transparência Municipal",
  OUTROS: "Outros",
};

const PLATAFORMA_COLORS: Record<PortalPlataforma, string> = {
  BLL: "bg-blue-100 text-blue-700",
  LICITANET: "bg-indigo-100 text-indigo-700",
  BETHA: "bg-teal-100 text-teal-700",
  BBMNET: "bg-orange-100 text-orange-700",
  COMPRASNET_SP: "bg-green-100 text-green-700",
  TCE_PR: "bg-purple-100 text-purple-700",
  TCE_RS: "bg-violet-100 text-violet-700",
  PORTAL_COMPRAS: "bg-yellow-100 text-yellow-700",
  LICITAR_DIGITAL: "bg-cyan-100 text-cyan-700",
  COMPRASNET: "bg-emerald-100 text-emerald-700",
  LICITACOES_E: "bg-sky-100 text-sky-700",
  TCE_SP: "bg-fuchsia-100 text-fuchsia-700",
  TCE_MG: "bg-rose-100 text-rose-700",
  TCE_BA: "bg-amber-100 text-amber-700",
  TCE_GO: "bg-lime-100 text-lime-700",
  COMPRAS_RS: "bg-violet-100 text-violet-700",
  TUDO_LICITA: "bg-pink-100 text-pink-700",
  PUBLICA: "bg-stone-100 text-stone-700",
  DOU: "bg-red-100 text-red-700",
  COMPRASNET_BA: "bg-emerald-100 text-emerald-700",
  TRANSPARENCIA_MUN: "bg-zinc-100 text-zinc-700",
  OUTROS: "bg-slate-100 text-slate-700",
};

type SupportStatus = "native" | "worker" | "beta";

const PLATFORM_SUPPORT: Record<PortalPlataforma, SupportStatus> = {
  BLL: "native",
  LICITANET: "worker",
  BETHA: "worker",
  BBMNET: "beta",
  COMPRASNET_SP: "beta",
  TCE_PR: "beta",
  TCE_RS: "beta",
  PORTAL_COMPRAS: "beta",
  LICITAR_DIGITAL: "native",
  COMPRASNET: "native",
  LICITACOES_E: "native",
  TCE_SP: "native",
  TCE_MG: "native",
  TCE_BA: "native",
  TCE_GO: "native",
  COMPRAS_RS: "beta",
  TUDO_LICITA: "beta",
  PUBLICA: "beta",
  DOU: "native",
  COMPRASNET_BA: "native",
  TRANSPARENCIA_MUN: "beta",
  OUTROS: "beta",
};

const SUPPORT_LABELS: Record<SupportStatus, string> = {
  native: "Suportado",
  worker: "Requer worker",
  beta: "Cobertura beta",
};

const SUPPORT_BADGE_STYLES: Record<SupportStatus, string> = {
  native: "bg-green-100 text-green-700",
  worker: "bg-amber-100 text-amber-800",
  beta: "bg-blue-100 text-blue-700",
};

const UF_LIST = [
  "AC","AL","AM","AP","BA","CE","DF","ES","GO","MA","MG",
  "MS","MT","PA","PB","PE","PI","PR","RJ","RN","RO","RR",
  "RS","SC","SE","SP","TO",
];

const emptyForm = {
  plataforma: "BLL" as PortalPlataforma,
  nome: "",
  municipio: "",
  uf: "",
  baseUrl: "",
  isActive: true,
};

function timeAgo(dateStr: string | null): string {
  if (!dateStr) return "Nunca";
  const d = new Date(dateStr);
  const diff = Date.now() - d.getTime();
  const h = Math.floor(diff / 3_600_000);
  if (h < 1) return "Há menos de 1h";
  if (h < 24) return `Há ${h}h`;
  const days = Math.floor(h / 24);
  return `Há ${days}d`;
}

export default function AdminPortaisPage() {
  const [portais, setPortais] = useState<Portal[]>([]);
  const [totalPortais, setTotalPortais] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [health, setHealth] = useState<PortaisHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [showDialog, setShowDialog] = useState(false);
  const [editingPortal, setEditingPortal] = useState<Portal | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [filterUf, setFilterUf] = useState("ALL");
  const [filterPlataforma, setFilterPlataforma] = useState("ALL");
  const [triggeringCron, setTriggeringCron] = useState(false);
  const [cronResult, setCronResult] = useState<string | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [discoverResult, setDiscoverResult] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<string | null>(null);

  async function loadPortais(p = page) {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(p), pageSize: "50" });
      if (filterPlataforma !== "ALL") params.set("plataforma", filterPlataforma);
      if (filterUf !== "ALL") params.set("uf", filterUf);
      if (search.trim()) params.set("q", search.trim());

      const [portaisRes, healthRes] = await Promise.all([
        fetch(`/api/admin/portais?${params}`),
        fetch("/api/admin/portais/health"),
      ]);

      if (portaisRes.ok) {
        const data = await portaisRes.json();
        setPortais(data.portais ?? []);
        setTotalPortais(data.total ?? 0);
        setTotalPages(data.pages ?? 1);
      }

      if (healthRes.ok) setHealth(await healthRes.json());
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setPage(1);
    loadPortais(1);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterPlataforma, filterUf, search]);

  useEffect(() => {
    loadPortais(page);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  useEffect(() => {
    const interval = window.setInterval(() => loadPortais(page), 30_000);
    return () => window.clearInterval(interval);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, filterPlataforma, filterUf, search]);

  function openCreate() {
    setEditingPortal(null);
    setForm(emptyForm);
    setShowDialog(true);
  }

  function openEdit(p: Portal) {
    setEditingPortal(p);
    setForm({
      plataforma: p.plataforma,
      nome: p.nome,
      municipio: p.municipio ?? "",
      uf: p.uf ?? "",
      baseUrl: p.baseUrl,
      isActive: p.isActive,
    });
    setShowDialog(true);
  }

  async function handleSave() {
    setSaving(true);
    try {
      const body = {
        ...form,
        municipio: form.municipio || null,
        uf: form.uf || null,
      };
      const res = editingPortal
        ? await fetch(`/api/admin/portais/${editingPortal.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          })
        : await fetch("/api/admin/portais", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
      if (res.ok) {
        setShowDialog(false);
        loadPortais();
      } else {
        const { error } = await res.json();
        alert(error ?? "Erro ao salvar");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string, nome: string) {
    if (!confirm(`Excluir portal "${nome}"? Todos os alertas serão removidos.`)) return;
    await fetch(`/api/admin/portais/${id}`, { method: "DELETE" });
    loadPortais();
  }

  async function handleToggle(p: Portal) {
    await fetch(`/api/admin/portais/${p.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !p.isActive }),
    });
    loadPortais();
  }

  async function dispararVerify() {
    setVerifying(true);
    setVerifyResult(null);
    try {
      const body: Record<string, unknown> = { limite: 500, concorrencia: 20 };
      if (filterPlataforma !== "ALL") body.plataforma = filterPlataforma;
      if (filterUf !== "ALL") body.uf = filterUf;
      const res = await fetch("/api/admin/portais/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      setVerifyResult(`✅ ${data.ativados} portais ativados de ${data.testados} testados. Banco: ${data.banco?.ativos ?? "?"} ativos no total.`);
      loadPortais(1);
    } catch {
      setVerifyResult("❌ Erro ao verificar portais");
    } finally {
      setVerifying(false);
    }
  }

  async function dispararDiscover() {
    setDiscovering(true);
    setDiscoverResult(null);
    try {
      const res = await fetch("/api/admin/portais/discover", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
      const data = await res.json();
      const total = data.totalCriados ?? 0;
      setDiscoverResult(`✅ ${total} novos portais descobertos e cadastrados. Banco: ${data.banco?.total ?? "?"} portais (${data.banco?.ativos ?? "?"} ativos)`);
      loadPortais();
    } catch {
      setDiscoverResult("❌ Erro ao descobrir portais");
    } finally {
      setDiscovering(false);
    }
  }

  async function dispararCron() {
    setTriggeringCron(true);
    setCronResult(null);
    try {
      const res = await fetch("/api/admin/portais/trigger-scan", {
        method: "POST",
      });
      const data = await res.json();
      setCronResult(
        `✅ Concluído: ${data.stats?.licitacoes ?? 0} licitações encontradas, ${data.stats?.inserted ?? 0} novas`
      );
      loadPortais();
    } catch {
      setCronResult("❌ Erro ao disparar o scan");
    } finally {
      setTriggeringCron(false);
    }
  }

  const filtered = portais;

  const totalAtivos = health?.stats.portaisAtivos ?? 0;
  const totalAlertas = portais.reduce((acc, p) => acc + (p._count?.alertas ?? 0), 0);
  const supportSummary = Object.entries(PLATAFORMA_LABELS).map(([plataforma, label]) => ({
    plataforma: plataforma as PortalPlataforma,
    label,
    support: PLATFORM_SUPPORT[plataforma as PortalPlataforma],
  }));
  const workerStatusLabel = !health?.workerUrl
    ? "Sem worker configurado"
    : health.workerOnline
      ? "Worker online"
      : "Worker indisponível";
  const workerStatusTone = !health?.workerUrl
    ? "text-amber-600"
    : health.workerOnline
      ? "text-green-600"
      : "text-red-600";

  return (
    <div className="container mx-auto p-6 space-y-6">
      <PageHeader
        title="Portais de Licitação"
        subtitle="Gerencie os portais monitorados pelo scraper multi-plataforma"
        actions={
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={dispararCron}
              disabled={triggeringCron}
            >
              <RefreshCw className={`mr-2 h-4 w-4 ${triggeringCron ? "animate-spin" : ""}`} />
              {triggeringCron ? "Executando..." : "Executar Scan"}
            </Button>
            <Button onClick={dispararVerify} size="sm" variant="outline" disabled={verifying}>
              <CheckCircle className={`mr-2 h-4 w-4 ${verifying ? "animate-spin" : ""}`} />
              {verifying ? "Verificando..." : "Verificar URLs"}
            </Button>
            <Button onClick={dispararDiscover} size="sm" variant="outline" disabled={discovering}>
              <Search className={`mr-2 h-4 w-4 ${discovering ? "animate-spin" : ""}`} />
              {discovering ? "Descobrindo..." : "Descobrir Portais"}
            </Button>
            <Button onClick={openCreate} size="sm">
              <Plus className="mr-2 h-4 w-4" />
              Novo Portal
            </Button>
          </div>
        }
      />

      {verifyResult && (
        <div className={`rounded-md border px-4 py-3 text-sm ${verifyResult.startsWith("✅") ? "bg-green-50 border-green-200 text-green-800" : "bg-red-50 border-red-200 text-red-800"}`}>
          {verifyResult}
        </div>
      )}

      {discoverResult && (
        <div className={`rounded-md border px-4 py-3 text-sm ${discoverResult.startsWith("✅") ? "bg-blue-50 border-blue-200 text-blue-800" : "bg-red-50 border-red-200 text-red-800"}`}>
          {discoverResult}
        </div>
      )}

      {cronResult && (
        <div className="rounded-md bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-800">
          {cronResult}
        </div>
      )}

      {health && (
        <div className="rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              Último scan: <strong>{health.stats.ultimoScan ? timeAgo(health.stats.ultimoScan) : "nunca"}</strong>
            </span>
            {health.stats.ultimoScanPortal && (
              <span>
                Portal: <strong>{health.stats.ultimoScanPortal}</strong>
              </span>
            )}
            <span>
              Portais com erro: <strong>{health.stats.portaisComErro}</strong>
            </span>
            {health.workerError && (
              <span className="text-red-600">
                Worker: {health.workerError}
              </span>
            )}
          </div>
        </div>
      )}

      <div className="rounded-md border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
        <div className="flex flex-wrap items-center gap-2">
          {supportSummary.map((item) => (
            <Badge
              key={item.plataforma}
              className={`border-0 ${SUPPORT_BADGE_STYLES[item.support]}`}
            >
              {item.label}: {SUPPORT_LABELS[item.support]}
            </Badge>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Licitanet e Betha usam integração dedicada via worker. As demais plataformas usam scraper genérico (beta), com cobertura inicial e menor precisão.
        </p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Total de Portais</p>
            <p className="text-3xl font-bold">{(health?.stats.totalPortais ?? totalPortais).toLocaleString("pt-BR")}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Portais Ativos</p>
            <p className="text-3xl font-bold text-green-600">{totalAtivos.toLocaleString("pt-BR")}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Alertas em 24h</p>
            <p className="text-3xl font-bold text-blue-600">{health?.stats.alertas24h ?? totalAlertas}</p>
            <p className="mt-1 text-xs text-muted-foreground">Total acumulado: {totalAlertas}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Scraper Worker</p>
            <p className={`text-sm font-semibold mt-1 ${workerStatusTone}`}>
              {workerStatusLabel}
            </p>
            <p className="text-xs truncate text-muted-foreground mt-1">{health?.workerUrl ?? "—"}</p>
          </CardContent>
        </Card>
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap gap-2">
        <Input
          placeholder="Buscar portais..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />
        <Select value={filterPlataforma} onChange={(e) => setFilterPlataforma(e.target.value)} className="w-40">
          <option value="ALL">Todas</option>
          {Object.entries(PLATAFORMA_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
        <Select value={filterUf} onChange={(e) => setFilterUf(e.target.value)} className="w-32">
          <option value="ALL">Todos os Estados</option>
          {UF_LIST.map((uf) => (
            <option key={uf} value={uf}>{uf}</option>
          ))}
        </Select>
      </div>

      {/* Lista de portais */}
      {loading ? (
        <div className="text-center py-12 text-muted-foreground">Carregando portais...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <Globe className="mx-auto h-12 w-12 mb-4 opacity-30" />
          <p>Nenhum portal cadastrado.</p>
          <Button onClick={openCreate} variant="outline" className="mt-4">
            <Plus className="mr-2 h-4 w-4" /> Cadastrar primeiro portal
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-muted-foreground px-1">
            <span>{totalPortais.toLocaleString("pt-BR")} portais encontrados — página {page} de {totalPages}</span>
            <div className="flex gap-1">
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>← Anterior</Button>
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Próxima →</Button>
            </div>
          </div>
          {filtered.map((portal) => (
            <Card
              key={portal.id}
              className={`transition-opacity ${!portal.isActive ? "opacity-60" : ""}`}
            >
              <CardContent className="p-4">
                <div className="flex flex-wrap items-start gap-3 justify-between">
                  {/* Info principal */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm">{portal.nome}</span>
                      <Badge
                        className={`text-xs border-0 ${PLATAFORMA_COLORS[portal.plataforma]}`}
                      >
                        {PLATAFORMA_LABELS[portal.plataforma]}
                      </Badge>
                      <Badge
                        className={`text-xs border-0 ${SUPPORT_BADGE_STYLES[PLATFORM_SUPPORT[portal.plataforma]]}`}
                      >
                        {SUPPORT_LABELS[PLATFORM_SUPPORT[portal.plataforma]]}
                      </Badge>
                      {portal.uf && (
                        <Badge variant="outline" className="text-xs">{portal.uf}</Badge>
                      )}
                      {portal.municipio && (
                        <span className="text-xs text-muted-foreground">{portal.municipio}</span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1 font-mono truncate">
                      {portal.baseUrl}
                    </p>
                    <div className="flex items-center gap-4 mt-2">
                      {/* Status do último scan */}
                      {portal.lastError ? (
                        <span className="flex items-center gap-1 text-xs text-red-600">
                          <XCircle className="h-3 w-3" />
                          Erro: {portal.lastError.slice(0, 60)}...
                        </span>
                      ) : portal.lastScrapedAt ? (
                        <span className="flex items-center gap-1 text-xs text-green-600">
                          <CheckCircle className="h-3 w-3" />
                          {timeAgo(portal.lastScrapedAt)}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Clock className="h-3 w-3" />
                          Nunca executado
                        </span>
                      )}
                      <span className="text-xs text-muted-foreground">
                        {portal._count?.alertas ?? 0} alerta(s)
                      </span>
                    </div>
                  </div>

                  {/* Ações */}
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={portal.isActive}
                        onChange={() => handleToggle(portal)}
                        aria-label="Ativar/desativar portal"
                        className="rounded cursor-pointer"
                      />
                      <span className="text-xs text-muted-foreground">
                        {portal.isActive ? "Ativo" : "Inativo"}
                      </span>
                    </div>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => openEdit(portal)}
                      aria-label="Editar"
                    >
                      <Edit className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      onClick={() => handleDelete(portal.id, portal.nome)}
                      aria-label="Excluir"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
          {totalPages > 1 && (
            <div className="flex justify-center gap-2 pt-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>← Anterior</Button>
              <span className="text-xs text-muted-foreground self-center">Página {page} de {totalPages}</span>
              <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Próxima →</Button>
            </div>
          )}
        </div>
      )}

      {/* Dialog de criação/edição */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingPortal ? "Editar Portal" : "Novo Portal"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <Label>Plataforma</Label>
              <Select
                value={form.plataforma}
                onChange={(e) => setForm((f) => ({ ...f, plataforma: e.target.value as PortalPlataforma }))}
              >
                {Object.entries(PLATAFORMA_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </Select>
            </div>

            <div className="space-y-1">
              <Label>Nome do Portal</Label>
              <Input
                value={form.nome}
                onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))}
                placeholder="Ex: BLL – Prefeitura de Campinas"
              />
            </div>

            <div className="space-y-1">
              <Label>URL Base</Label>
              <Input
                value={form.baseUrl}
                onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))}
                placeholder="https://bllcompras.com/..."
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Município</Label>
                <Input
                  value={form.municipio}
                  onChange={(e) => setForm((f) => ({ ...f, municipio: e.target.value }))}
                  placeholder="São Paulo"
                />
              </div>
              <div className="space-y-1">
                <Label>Estado (UF)</Label>
                <Select
                  value={form.uf || ""}
                  onChange={(e) => setForm((f) => ({ ...f, uf: e.target.value }))}
                >
                  <option value="">— Todos —</option>
                  {UF_LIST.map((uf) => (
                    <option key={uf} value={uf}>{uf}</option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                id="portal-active"
                checked={form.isActive}
                onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                className="rounded cursor-pointer"
              />
              <Label htmlFor="portal-active">Portal ativo</Label>
            </div>

            {PLATFORM_SUPPORT[form.plataforma] === "beta" && (
                <div className="flex items-start gap-2 rounded-md bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                  <span>
                    Esta plataforma usa scraper genérico (beta). Para melhor precisão,
                    valide as URLs e acompanhe resultados de falso positivo/negativo.
                  </span>
                </div>
              )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDialog(false)}>
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={saving || !form.nome || !form.baseUrl}>
              {saving ? "Salvando..." : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

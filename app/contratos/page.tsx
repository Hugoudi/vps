"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  FileSignature, Plus, AlertTriangle, CheckCircle2, Clock,
  ChevronRight, CalendarDays, DollarSign, Building2, Pencil, Trash2, RefreshCw,
} from "lucide-react";

// ─── Tipos ────────────────────────────────────────────────────────────────────

interface Aditivo {
  id: string;
  numero: string | null;
  tipo: string;
  dataAssinatura: string;
  novaDataFim: string | null;
  acrescimoValor: number | null;
  motivo: string | null;
}

interface Contrato {
  id: string;
  createdAt: string;
  numero: string | null;
  objeto: string;
  orgao: string;
  valorInicial: number;
  valorAtual: number;
  dataInicio: string;
  dataFim: string;
  dataFimAtual: string;
  diasRestantes: number;
  indiceReajuste: string;
  status: string;
  observacao: string | null;
  company: { id: string; name: string; cnpj: string | null } | null;
  aditivos: Aditivo[];
}

const STATUS_CONFIG = {
  VIGENTE: { label: "Vigente", color: "bg-green-100 text-green-700", icon: CheckCircle2 },
  VENCENDO: { label: "Vencendo", color: "bg-amber-100 text-amber-700", icon: AlertTriangle },
  VENCIDO: { label: "Vencido", color: "bg-red-100 text-red-700", icon: AlertTriangle },
  ENCERRADO: { label: "Encerrado", color: "bg-slate-100 text-slate-500", icon: CheckCircle2 },
  SUSPENSO: { label: "Suspenso", color: "bg-purple-100 text-purple-700", icon: Clock },
};

const INDICES = ["NENHUM", "IPCA", "INPC", "IGPM", "IGPDI"];
const TIPOS_ADITIVO = [
  { value: "PRAZO", label: "Prorrogação de Prazo" },
  { value: "VALOR", label: "Acréscimo/Supressão de Valor" },
  { value: "PRAZO_E_VALOR", label: "Prazo e Valor" },
  { value: "SUPRESSAO", label: "Supressão de Objeto" },
  { value: "OBJETO", label: "Alteração de Objeto" },
];

// Mapeia valores do enum Prisma (lidos do banco) para labels de exibição
const ADITIVO_TIPO_LABELS: Record<string, string> = {
  PRAZO: "Prorrogação de Prazo",
  VALOR: "Acréscimo/Supressão de Valor",
  PRAZO_E_VALOR: "Prazo e Valor",
  SUPRESSAO: "Supressão de Objeto",
  OBJETO: "Alteração de Objeto",
  PRORROGACAO_PRAZO: "Prorrogação de Prazo",
  ACRESCIMO_VALOR: "Acréscimo de Valor",
  REDUCAO_VALOR: "Redução de Valor",
  ACRESCIMO_QUANTIDADE: "Acréscimo de Quantidade",
  ACRESSIMO_QUANTIDADE: "Acréscimo de Quantidade",
  ALTERACAO_CLAUSULA: "Alteração de Cláusula",
  OUTRO: "Outro",
};

function labelAditivo(tipo: string): string {
  return ADITIVO_TIPO_LABELS[tipo] ?? TIPOS_ADITIVO.find((t) => t.value === tipo)?.label ?? tipo;
}

function fBRL(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function fDate(d: string) {
  return new Date(d).toLocaleDateString("pt-BR");
}

// ─── Formulário de contrato ───────────────────────────────────────────────────

type ContratoForm = {
  numero: string; objeto: string; orgao: string; companyId: string;
  valorInicial: string; dataInicio: string; dataFim: string;
  indiceReajuste: string; observacao: string;
};

const emptyForm: ContratoForm = {
  numero: "", objeto: "", orgao: "", companyId: "",
  valorInicial: "", dataInicio: "", dataFim: "",
  indiceReajuste: "NENHUM", observacao: "",
};

// ─── Página ───────────────────────────────────────────────────────────────────

export default function ContratosPage() {
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editando, setEditando] = useState<Contrato | null>(null);
  const [form, setForm] = useState<ContratoForm>(emptyForm);
  const [detalhe, setDetalhe] = useState<Contrato | null>(null);
  const [aditivoForm, setAditivoForm] = useState({ tipo: "PRAZO", dataAssinatura: "", novaDataFim: "", acrescimoValor: "", motivo: "", numero: "" });
  const [showAditivo, setShowAditivo] = useState(false);

  // Buscar empresas
  const { data: companiesData } = useQuery<{ companies: { id: string; name: string }[] }>({
    queryKey: ["companies-contratos"],
    queryFn: () => fetch("/api/companies").then((r) => r.json()),
    staleTime: 5 * 60_000,
  });
  const companies = companiesData?.companies ?? [];

  // Buscar contratos
  const { data, isLoading, refetch } = useQuery<{ contratos: Contrato[] }>({
    queryKey: ["contratos"],
    queryFn: () => fetch("/api/contratos").then((r) => r.json()),
    staleTime: 60_000,
  });
  const contratos = data?.contratos ?? [];

  // Criar contrato
  const criar = useMutation({
    mutationFn: (body: object) =>
      fetch("/api/contratos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["contratos"] }); setShowForm(false); setForm(emptyForm); },
  });

  // Editar contrato
  const editar = useMutation({
    mutationFn: ({ id, body }: { id: string; body: object }) =>
      fetch(`/api/contratos/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["contratos"] }); setShowForm(false); setEditando(null); setForm(emptyForm); },
  });

  // Excluir contrato
  const excluir = useMutation({
    mutationFn: (id: string) => fetch(`/api/contratos/${id}`, { method: "DELETE" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["contratos"] }); setDetalhe(null); },
  });

  // Adicionar aditivo
  const adicionarAditivo = useMutation({
    mutationFn: (body: object) =>
      fetch(`/api/contratos/${detalhe!.id}/aditivos`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["contratos"] }); setShowAditivo(false); refetch().then((d) => { const fresh = d.data?.contratos.find((c) => c.id === detalhe?.id); if (fresh) setDetalhe(fresh); }); },
  });

  function abrirCriacao() { setEditando(null); setForm(emptyForm); setShowForm(true); }
  function abrirEdicao(c: Contrato) {
    setEditando(c);
    setForm({
      numero: c.numero ?? "", objeto: c.objeto, orgao: c.orgao,
      companyId: c.company?.id ?? "", valorInicial: c.valorInicial.toString(),
      dataInicio: c.dataInicio.slice(0, 10), dataFim: c.dataFim.slice(0, 10),
      indiceReajuste: c.indiceReajuste, observacao: c.observacao ?? "",
    });
    setShowForm(true);
  }

  function salvar() {
    const body = {
      ...form,
      valorInicial: parseFloat(form.valorInicial) || 0,
      companyId: form.companyId || null,
    };
    if (editando) editar.mutate({ id: editando.id, body });
    else criar.mutate(body);
  }

  const vencendoEm30 = contratos.filter((c) => c.diasRestantes > 0 && c.diasRestantes <= 30 && c.status === "VIGENTE");
  const vencidos = contratos.filter((c) => c.status === "VENCIDO");

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <PageHeader
        title="Gestão de Contratos"
        subtitle="Controle de vigência, aditivos e alertas de vencimento."
        actions={
          <Button onClick={abrirCriacao} className="gap-2">
            <Plus className="w-4 h-4 shrink-0" /> Novo Contrato
          </Button>
        }
      />

      {/* Alertas */}
      {(vencendoEm30.length > 0 || vencidos.length > 0) && (
        <div className="space-y-2">
          {vencidos.length > 0 && (
            <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <strong>{vencidos.length} contrato{vencidos.length > 1 ? "s" : ""} vencido{vencidos.length > 1 ? "s" : ""}</strong> — necessita ação.
            </div>
          )}
          {vencendoEm30.length > 0 && (
            <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-700">
              <Clock className="w-4 h-4 flex-shrink-0" />
              <strong>{vencendoEm30.length} contrato{vencendoEm30.length > 1 ? "s" : ""}</strong> vencendo nos próximos 30 dias.
            </div>
          )}
        </div>
      )}

      {/* Lista de contratos */}
      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Carregando...</div>
      ) : contratos.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <FileSignature className="w-10 h-10 mx-auto mb-3 opacity-30" />
            <p>Nenhum contrato cadastrado.</p>
            <Button variant="ghost" className="mt-3" onClick={abrirCriacao}>Cadastrar primeiro contrato</Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {contratos.map((c) => {
            const st = STATUS_CONFIG[c.status as keyof typeof STATUS_CONFIG] ?? STATUS_CONFIG.VIGENTE;
            const Icon = st.icon;
            const alertaVenc = c.diasRestantes <= 30 && c.diasRestantes > 0 && c.status === "VIGENTE";
            return (
              <Card key={c.id} className={`cursor-pointer hover:shadow-md transition-shadow ${alertaVenc ? "border-amber-300" : ""}`} onClick={() => setDetalhe(c)}>
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded font-medium ${st.color}`}>
                          <Icon className="w-3 h-3 shrink-0" />
                          {st.label}
                        </span>
                        {c.numero && <span className="text-xs text-muted-foreground">{c.numero}</span>}
                        {c.aditivos.length > 0 && (
                          <span className="text-xs bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded">
                            {c.aditivos.length} aditivo{c.aditivos.length > 1 ? "s" : ""}
                          </span>
                        )}
                      </div>
                      <p className="font-medium text-sm line-clamp-1">{c.objeto}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{c.orgao}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-semibold text-sm">{fBRL(c.valorAtual)}</p>
                      <p className="text-xs text-muted-foreground">
                        Vence {fDate(c.dataFimAtual)}
                        {c.diasRestantes > 0 ? ` (${c.diasRestantes}d)` : ""}
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal: formulário de criação/edição */}
      <Dialog open={showForm} onOpenChange={(o) => { if (!o) { setShowForm(false); setEditando(null); } }}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editando ? "Editar Contrato" : "Novo Contrato"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label>Número do contrato</Label>
                <Input placeholder="CT-042/2026" value={form.numero} onChange={(e) => setForm({ ...form, numero: e.target.value })} />
              </div>
              <div>
                <Label>Empresa licitante</Label>
                <Select value={form.companyId} onChange={(e) => setForm({ ...form, companyId: e.target.value })}>
                  <option value="">Não vincular</option>
                  {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </div>
            </div>
            <div>
              <Label>Objeto *</Label>
              <Input placeholder="Fornecimento de..." value={form.objeto} onChange={(e) => setForm({ ...form, objeto: e.target.value })} />
            </div>
            <div>
              <Label>Órgão contratante *</Label>
              <Input placeholder="Secretaria de..." value={form.orgao} onChange={(e) => setForm({ ...form, orgao: e.target.value })} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <Label>Valor inicial (R$) *</Label>
                <Input type="number" placeholder="50000" value={form.valorInicial} onChange={(e) => setForm({ ...form, valorInicial: e.target.value })} />
              </div>
              <div>
                <Label>Início *</Label>
                <Input type="date" value={form.dataInicio} onChange={(e) => setForm({ ...form, dataInicio: e.target.value })} />
              </div>
              <div>
                <Label>Vencimento *</Label>
                <Input type="date" value={form.dataFim} onChange={(e) => setForm({ ...form, dataFim: e.target.value })} />
              </div>
            </div>
            <div>
              <Label>Índice de reajuste</Label>
              <Select value={form.indiceReajuste} onChange={(e) => setForm({ ...form, indiceReajuste: e.target.value })}>
                {INDICES.map((i) => <option key={i} value={i}>{i === "NENHUM" ? "Sem reajuste" : i}</option>)}
              </Select>
            </div>
            <div>
              <Label>Observações</Label>
              <Input placeholder="Notas internas..." value={form.observacao} onChange={(e) => setForm({ ...form, observacao: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setShowForm(false); setEditando(null); }}>Cancelar</Button>
            <Button onClick={salvar} disabled={criar.isPending || editar.isPending}>
              {criar.isPending || editar.isPending ? "Salvando..." : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: detalhe do contrato */}
      <Dialog open={!!detalhe} onOpenChange={(o) => { if (!o) setDetalhe(null); }}>
        {detalhe && (
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle className="flex flex-wrap items-center gap-2">
                <FileSignature className="w-5 h-5 shrink-0" />
                {detalhe.numero ? `${detalhe.numero} — ` : ""}{detalhe.objeto.slice(0, 60)}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              {/* Dados principais */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">Órgão</p>
                  <p className="font-medium">{detalhe.orgao}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Empresa</p>
                  <p className="font-medium">{detalhe.company?.name ?? "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Valor inicial</p>
                  <p className="font-medium">{fBRL(detalhe.valorInicial)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Valor atual</p>
                  <p className="font-medium text-green-700">{fBRL(detalhe.valorAtual)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Vigência original</p>
                  <p className="font-medium">{fDate(detalhe.dataInicio)} → {fDate(detalhe.dataFim)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Vigência atual</p>
                  <p className="font-medium">{fDate(detalhe.dataFimAtual)} ({detalhe.diasRestantes > 0 ? `${detalhe.diasRestantes} dias` : "vencido"})</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Reajuste</p>
                  <p className="font-medium">{detalhe.indiceReajuste === "NENHUM" ? "Sem reajuste" : detalhe.indiceReajuste}</p>
                </div>
              </div>

              {/* Aditivos */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-sm font-semibold">Aditivos ({detalhe.aditivos.length})</p>
                  <Button size="sm" variant="ghost" onClick={() => { setShowAditivo(true); setAditivoForm({ tipo: "PRAZO", dataAssinatura: "", novaDataFim: "", acrescimoValor: "", motivo: "", numero: "" }); }}>
                    <Plus className="w-3 h-3 mr-1 shrink-0" /> Adicionar
                  </Button>
                </div>
                {detalhe.aditivos.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nenhum aditivo registrado.</p>
                ) : (
                  <div className="space-y-2">
                    {detalhe.aditivos.map((a) => (
                      <div key={a.id} className="flex items-center justify-between bg-slate-50 rounded p-2 text-xs">
                        <div>
                          <span className="font-medium">{a.numero || labelAditivo(a.tipo)}</span>
                          {a.novaDataFim && <span className="ml-2 text-muted-foreground">→ {fDate(a.novaDataFim)}</span>}
                          {a.acrescimoValor != null && <span className={`ml-2 font-medium ${a.acrescimoValor >= 0 ? "text-green-700" : "text-red-600"}`}>{a.acrescimoValor >= 0 ? "+" : ""}{fBRL(a.acrescimoValor)}</span>}
                        </div>
                        <span className="text-muted-foreground">{fDate(a.dataAssinatura)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <DialogFooter className="gap-2">
              <Button variant="ghost" size="sm" className="text-red-600 hover:text-red-700" onClick={() => { if (confirm("Excluir contrato?")) excluir.mutate(detalhe.id); }}>
                <Trash2 className="w-4 h-4 mr-1 shrink-0" /> Excluir
              </Button>
              <Button variant="ghost" size="sm" onClick={() => { abrirEdicao(detalhe); setDetalhe(null); }}>
                <Pencil className="w-4 h-4 mr-1 shrink-0" /> Editar
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      {/* Modal: novo aditivo */}
      <Dialog open={showAditivo} onOpenChange={setShowAditivo}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Registrar Aditivo</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label>Número</Label>
                <Input placeholder="1º Aditivo" value={aditivoForm.numero} onChange={(e) => setAditivoForm({ ...aditivoForm, numero: e.target.value })} />
              </div>
              <div>
                <Label>Tipo *</Label>
                <Select value={aditivoForm.tipo} onChange={(e) => setAditivoForm({ ...aditivoForm, tipo: e.target.value })}>
                  {TIPOS_ADITIVO.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </Select>
              </div>
            </div>
            <div>
              <Label>Data de assinatura *</Label>
              <Input type="date" value={aditivoForm.dataAssinatura} onChange={(e) => setAditivoForm({ ...aditivoForm, dataAssinatura: e.target.value })} />
            </div>
            {(aditivoForm.tipo === "PRAZO" || aditivoForm.tipo === "PRAZO_E_VALOR") && (
              <div>
                <Label>Nova data de vencimento</Label>
                <Input type="date" value={aditivoForm.novaDataFim} onChange={(e) => setAditivoForm({ ...aditivoForm, novaDataFim: e.target.value })} />
              </div>
            )}
            {(aditivoForm.tipo === "VALOR" || aditivoForm.tipo === "PRAZO_E_VALOR" || aditivoForm.tipo === "SUPRESSAO") && (
              <div>
                <Label>Acréscimo/Supressão de valor (R$)</Label>
                <Input type="number" placeholder="-5000 para supressão" value={aditivoForm.acrescimoValor} onChange={(e) => setAditivoForm({ ...aditivoForm, acrescimoValor: e.target.value })} />
              </div>
            )}
            <div>
              <Label>Motivo</Label>
              <Input placeholder="Justificativa do aditivo..." value={aditivoForm.motivo} onChange={(e) => setAditivoForm({ ...aditivoForm, motivo: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowAditivo(false)}>Cancelar</Button>
            <Button onClick={() => adicionarAditivo.mutate(aditivoForm)} disabled={adicionarAditivo.isPending}>
              {adicionarAditivo.isPending ? "Salvando..." : "Registrar Aditivo"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

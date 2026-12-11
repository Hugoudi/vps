"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Plus, PenLine, Trash2, CheckCircle, XCircle, Ban, ChevronDown, ChevronUp } from "lucide-react";

type AdesaoStatus = "PENDENTE" | "ACEITA" | "RECUSADA" | "ENCERRADA";

interface AdesaoItem {
  id: string;
  quantidadeSolicitada: number;
  quantidadeAutorizada: number;
  valorUnitario: number;
  ataItem: { id: string; quantidadeContratada: number; bidItem: { description?: string; descricaoTecnica?: string } };
}

interface Adesao {
  id: string;
  orgaoAderente: string;
  cnpjAderente?: string;
  municipio?: string;
  uf?: string;
  responsavel?: string;
  telefone?: string;
  email?: string;
  dataSolicitacao: string;
  dataAceite?: string;
  dataEncerramento?: string;
  numeroAutorizacao?: string;
  observacao?: string;
  status: AdesaoStatus;
  items: AdesaoItem[];
}

interface AtaItem {
  id: string;
  quantidadeContratada: number;
  valorUnitario: number;
  bidItem: { description?: string; descricaoTecnica?: string };
}

const STATUS_LABEL: Record<AdesaoStatus, string> = {
  PENDENTE: "Pendente",
  ACEITA: "Aceita",
  RECUSADA: "Recusada",
  ENCERRADA: "Encerrada",
};

const STATUS_COLOR: Record<AdesaoStatus, string> = {
  PENDENTE: "bg-yellow-100 text-yellow-800",
  ACEITA: "bg-green-100 text-green-800",
  RECUSADA: "bg-red-100 text-red-800",
  ENCERRADA: "bg-slate-100 text-slate-700",
};

function fmt(n: number) {
  return n.toLocaleString("pt-BR", { minimumFractionDigits: 2 });
}

function fmtDate(s?: string) {
  if (!s) return "—";
  return new Date(s).toLocaleDateString("pt-BR");
}

export default function AtaAdesoes({ ataId, ataItems }: { ataId: string; ataItems: AtaItem[] }) {
  const [adesoes, setAdesoes] = useState<Adesao[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const emptyForm = {
    orgaoAderente: "",
    cnpjAderente: "",
    municipio: "",
    uf: "",
    responsavel: "",
    telefone: "",
    email: "",
    dataSolicitacao: new Date().toISOString().split("T")[0],
    numeroAutorizacao: "",
    observacao: "",
    items: ataItems.map((it) => ({
      ataItemId: it.id,
      quantidadeSolicitada: 0,
      quantidadeAutorizada: 0,
      valorUnitario: it.valorUnitario,
      enabled: false,
    })),
  };
  const [form, setForm] = useState(emptyForm);

  const fetchAdesoes = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/atas/${ataId}/adesoes`);
      const data = await res.json();
      setAdesoes(Array.isArray(data) ? data : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchAdesoes(); }, [ataId]);

  const handleSubmit = async () => {
    setError(null);
    setSaving(true);
    try {
      const itemsPayload = form.items
        .filter((it) => it.enabled && it.quantidadeSolicitada > 0)
        .map((it) => ({
          ataItemId: it.ataItemId,
          quantidadeSolicitada: it.quantidadeSolicitada,
          quantidadeAutorizada: it.quantidadeAutorizada,
          valorUnitario: it.valorUnitario,
        }));

      if (itemsPayload.length === 0) {
        setError("Selecione pelo menos um item com quantidade.");
        return;
      }

      const res = await fetch(`/api/atas/${ataId}/adesoes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, items: itemsPayload }),
      });
      if (!res.ok) {
        const err = await res.json();
        setError(typeof err.error === "string" ? err.error : "Erro ao salvar adesão.");
        return;
      }
      setShowForm(false);
      setForm(emptyForm);
      await fetchAdesoes();
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (adesaoId: string, status: AdesaoStatus) => {
    const extra: Record<string, string> = {};
    if (status === "ACEITA") extra.dataAceite = new Date().toISOString();
    if (status === "ENCERRADA") extra.dataEncerramento = new Date().toISOString();
    await fetch(`/api/atas/${ataId}/adesoes/${adesaoId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, ...extra }),
    });
    await fetchAdesoes();
  };

  const handleDelete = async (adesaoId: string) => {
    if (!confirm("Remover adesão?")) return;
    await fetch(`/api/atas/${ataId}/adesoes/${adesaoId}`, { method: "DELETE" });
    await fetchAdesoes();
  };

  const itemLabel = (it: AtaItem) =>
    it.bidItem?.descricaoTecnica || it.bidItem?.description || it.id;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-slate-800">Adesões (Carona)</h3>
          <p className="text-xs text-slate-500 mt-0.5">Art. 86 da Lei 14.133/2021 · limite de 50% da qtd. contratada por aderente</p>
        </div>
        <Button size="sm" onClick={() => { setShowForm(true); setForm({ ...emptyForm, items: ataItems.map(it => ({ ataItemId: it.id, quantidadeSolicitada: 0, quantidadeAutorizada: 0, valorUnitario: it.valorUnitario, enabled: false })) }); }} className="gap-1">
          <Plus className="h-4 w-4" /> Nova Adesão
        </Button>
      </div>

      {/* Lista */}
      {loading ? (
        <p className="text-sm text-slate-400">Carregando...</p>
      ) : adesoes.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-slate-400 text-sm">
          Nenhuma adesão registrada.<br />
          <span className="text-xs">Clique em "Nova Adesão" para registrar um órgão aderente.</span>
        </div>
      ) : (
        <div className="space-y-2">
          {adesoes.map((ad) => (
            <div key={ad.id} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              {/* Row */}
              <div className="flex items-center gap-3 px-4 py-3">
                <button
                  className="flex-1 text-left min-w-0"
                  onClick={() => setExpanded(expanded === ad.id ? null : ad.id)}
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-slate-800 text-sm truncate">{ad.orgaoAderente}</span>
                    {ad.municipio && <span className="text-xs text-slate-500">{ad.municipio}{ad.uf ? `/${ad.uf}` : ""}</span>}
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${STATUS_COLOR[ad.status]}`}>
                      {STATUS_LABEL[ad.status]}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Solicitação: {fmtDate(ad.dataSolicitacao)}
                    {ad.numeroAutorizacao && <> · Nº {ad.numeroAutorizacao}</>}
                    {ad.dataAceite && <> · Aceita em {fmtDate(ad.dataAceite)}</>}
                  </div>
                </button>

                {/* Ações rápidas */}
                <div className="flex items-center gap-1 flex-shrink-0">
                  {ad.status === "PENDENTE" && (
                    <>
                      <button title="Aceitar" onClick={() => updateStatus(ad.id, "ACEITA")} className="p-1.5 rounded hover:bg-green-50 text-green-600">
                        <CheckCircle className="h-4 w-4" />
                      </button>
                      <button title="Recusar" onClick={() => updateStatus(ad.id, "RECUSADA")} className="p-1.5 rounded hover:bg-red-50 text-red-500">
                        <XCircle className="h-4 w-4" />
                      </button>
                    </>
                  )}
                  {ad.status === "ACEITA" && (
                    <button title="Encerrar" onClick={() => updateStatus(ad.id, "ENCERRADA")} className="p-1.5 rounded hover:bg-slate-100 text-slate-500">
                      <Ban className="h-4 w-4" />
                    </button>
                  )}
                  <button title="Excluir" onClick={() => handleDelete(ad.id)} className="p-1.5 rounded hover:bg-red-50 text-red-400">
                    <Trash2 className="h-4 w-4" />
                  </button>
                  <button onClick={() => setExpanded(expanded === ad.id ? null : ad.id)} className="p-1.5 rounded hover:bg-slate-100 text-slate-400">
                    {expanded === ad.id ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Detalhes expandidos */}
              {expanded === ad.id && (
                <div className="border-t border-slate-100 px-4 py-3 bg-slate-50 space-y-3">
                  {/* Contato */}
                  <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs text-slate-600">
                    {ad.cnpjAderente && <span><b>CNPJ:</b> {ad.cnpjAderente}</span>}
                    {ad.responsavel && <span><b>Responsável:</b> {ad.responsavel}</span>}
                    {ad.telefone && <span><b>Telefone:</b> {ad.telefone}</span>}
                    {ad.email && <span><b>E-mail:</b> {ad.email}</span>}
                    {ad.dataEncerramento && <span><b>Encerrada em:</b> {fmtDate(ad.dataEncerramento)}</span>}
                    {ad.observacao && <span className="col-span-2"><b>Observação:</b> {ad.observacao}</span>}
                  </div>
                  {/* Itens */}
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="text-left text-slate-500 border-b border-slate-200">
                        <th className="pb-1 pr-2">Item</th>
                        <th className="pb-1 pr-2 text-right">Qtd Solicitada</th>
                        <th className="pb-1 pr-2 text-right">Qtd Autorizada</th>
                        <th className="pb-1 text-right">Valor Unit.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ad.items.map((it) => (
                        <tr key={it.id} className="border-b border-slate-100 last:border-0">
                          <td className="py-1 pr-2 text-slate-700 max-w-xs truncate">
                            {it.ataItem.bidItem?.descricaoTecnica || it.ataItem.bidItem?.description || it.ataItem.id}
                          </td>
                          <td className="py-1 pr-2 text-right">{fmt(it.quantidadeSolicitada)}</td>
                          <td className="py-1 pr-2 text-right">{fmt(it.quantidadeAutorizada)}</td>
                          <td className="py-1 text-right">R$ {fmt(it.valorUnitario)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Dialog: nova adesão */}
      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogTitle>Nova Adesão (Carona)</DialogTitle>

          {error && <p className="text-sm text-red-500 bg-red-50 rounded p-2">{error}</p>}

          <div className="space-y-4 mt-2">
            {/* Dados do aderente */}
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="text-xs font-medium text-slate-600">Órgão Aderente *</label>
                <input className="w-full mt-1 border rounded-lg px-3 py-2 text-sm" placeholder="Ex: Prefeitura Municipal de Santos" value={form.orgaoAderente} onChange={e => setForm(f => ({ ...f, orgaoAderente: e.target.value }))} />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">CNPJ</label>
                <input className="w-full mt-1 border rounded-lg px-3 py-2 text-sm" placeholder="00.000.000/0001-00" value={form.cnpjAderente} onChange={e => setForm(f => ({ ...f, cnpjAderente: e.target.value }))} />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Município / UF</label>
                <div className="flex gap-2 mt-1">
                  <input className="flex-1 border rounded-lg px-3 py-2 text-sm" placeholder="Município" value={form.municipio} onChange={e => setForm(f => ({ ...f, municipio: e.target.value }))} />
                  <input className="w-16 border rounded-lg px-3 py-2 text-sm uppercase" placeholder="UF" maxLength={2} value={form.uf} onChange={e => setForm(f => ({ ...f, uf: e.target.value.toUpperCase() }))} />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Responsável</label>
                <input className="w-full mt-1 border rounded-lg px-3 py-2 text-sm" value={form.responsavel} onChange={e => setForm(f => ({ ...f, responsavel: e.target.value }))} />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Telefone</label>
                <input className="w-full mt-1 border rounded-lg px-3 py-2 text-sm" value={form.telefone} onChange={e => setForm(f => ({ ...f, telefone: e.target.value }))} />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">E-mail</label>
                <input className="w-full mt-1 border rounded-lg px-3 py-2 text-sm" type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Data da Solicitação</label>
                <input className="w-full mt-1 border rounded-lg px-3 py-2 text-sm" type="date" value={form.dataSolicitacao} onChange={e => setForm(f => ({ ...f, dataSolicitacao: e.target.value }))} />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Nº da Autorização</label>
                <input className="w-full mt-1 border rounded-lg px-3 py-2 text-sm" placeholder="Nº do ofício / autorização" value={form.numeroAutorizacao} onChange={e => setForm(f => ({ ...f, numeroAutorizacao: e.target.value }))} />
              </div>
              <div className="col-span-2">
                <label className="text-xs font-medium text-slate-600">Observação</label>
                <textarea className="w-full mt-1 border rounded-lg px-3 py-2 text-sm" rows={2} value={form.observacao} onChange={e => setForm(f => ({ ...f, observacao: e.target.value }))} />
              </div>
            </div>

            {/* Itens */}
            <div>
              <p className="text-xs font-semibold text-slate-700 mb-2">Itens solicitados <span className="font-normal text-slate-500">(limite: 50% da qtd. contratada por item)</span></p>
              <div className="space-y-2">
                {form.items.map((it, idx) => {
                  const ataItem = ataItems.find(a => a.id === it.ataItemId);
                  const limite = (ataItem?.quantidadeContratada ?? 0) * 0.5;
                  return (
                    <div key={it.ataItemId} className={`rounded-lg border p-3 ${it.enabled ? "border-blue-200 bg-blue-50" : "border-slate-100"}`}>
                      <label className="flex items-start gap-2 cursor-pointer">
                        <input type="checkbox" className="mt-0.5" checked={it.enabled} onChange={e => setForm(f => ({ ...f, items: f.items.map((x, i) => i === idx ? { ...x, enabled: e.target.checked } : x) }))} />
                        <span className="text-sm text-slate-700 flex-1">{ataItem ? itemLabel(ataItem) : it.ataItemId}</span>
                        <span className="text-xs text-slate-500">Limite: {fmt(limite)}</span>
                      </label>
                      {it.enabled && (
                        <div className="grid grid-cols-3 gap-2 mt-2 pl-6">
                          <div>
                            <label className="text-xs text-slate-500">Qtd Solicitada</label>
                            <input type="number" min={0} max={limite} step={1} className="w-full mt-0.5 border rounded px-2 py-1 text-sm" value={it.quantidadeSolicitada} onChange={e => setForm(f => ({ ...f, items: f.items.map((x, i) => i === idx ? { ...x, quantidadeSolicitada: Number(e.target.value) } : x) }))} />
                          </div>
                          <div>
                            <label className="text-xs text-slate-500">Qtd Autorizada</label>
                            <input type="number" min={0} max={it.quantidadeSolicitada} step={1} className="w-full mt-0.5 border rounded px-2 py-1 text-sm" value={it.quantidadeAutorizada} onChange={e => setForm(f => ({ ...f, items: f.items.map((x, i) => i === idx ? { ...x, quantidadeAutorizada: Number(e.target.value) } : x) }))} />
                          </div>
                          <div>
                            <label className="text-xs text-slate-500">Valor Unitário (R$)</label>
                            <input type="number" min={0} step={0.01} className="w-full mt-0.5 border rounded px-2 py-1 text-sm" value={it.valorUnitario} onChange={e => setForm(f => ({ ...f, items: f.items.map((x, i) => i === idx ? { ...x, valorUnitario: Number(e.target.value) } : x) }))} />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setShowForm(false)}>Cancelar</Button>
              <Button onClick={handleSubmit} disabled={saving}>{saving ? "Salvando..." : "Registrar Adesão"}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

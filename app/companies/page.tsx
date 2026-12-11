"use client";

import { useState, useEffect } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Pencil, Plus, Trash2, Building2 } from "lucide-react";

// ─── Tipos ────────────────────────────────────────────────────────────────────

type Company = {
  id: string;
  name: string;
  cnpj: string | null;
  ie: string | null;
  endereco: string | null;
  numero: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  cep: string | null;
  telefone: string | null;
  email: string | null;
  banco: string | null;
  agencia: string | null;
  conta: string | null;
  pix: string | null;
  representanteNome: string | null;
  representanteNacionalidade: string | null;
  representanteEstadoCivil: string | null;
  representanteRg: string | null;
  representanteRgOrgao: string | null;
  representanteCpf: string | null;
  representanteCargo: string | null;
  representanteTelefone: string | null;
  representanteEndereco: string | null;
  validadeProposta: string | null;
  isActive: boolean;
};

const emptyForm: Omit<Company, "id" | "isActive"> = {
  name: "", cnpj: "", ie: "", endereco: "", numero: "", bairro: "", cidade: "",
  uf: "", cep: "", telefone: "", email: "",
  banco: "", agencia: "", conta: "", pix: "",
  representanteNome: "", representanteNacionalidade: "BRASILEIRO", representanteEstadoCivil: "",
  representanteRg: "", representanteRgOrgao: "", representanteCpf: "", representanteCargo: "PROPRIETÁRIO",
  representanteTelefone: "", representanteEndereco: "", validadeProposta: "60",
};

function f(v: string | null | undefined) { return v ?? ""; }

// ─── Subcomponentes do formulário (fora do modal para evitar remontagem) ─────

function Section({ title }: { title: string }) {
  return (
    <div className="col-span-2 mt-2 mb-1 border-b pb-1">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>
    </div>
  );
}

type InpProps = { value: string; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void };

function Field({ label, id, placeholder, half, inp }: { label: string; id: keyof typeof emptyForm; placeholder?: string; half?: boolean; inp: (key: keyof typeof emptyForm) => InpProps }) {
  return (
    <div className={half ? "" : "col-span-2"}>
      <label className="block text-xs font-medium text-slate-600 mb-0.5">{label}</label>
      <Input placeholder={placeholder} {...inp(id)} />
    </div>
  );
}

// ─── Modal de edição ──────────────────────────────────────────────────────────

function CompanyModal({
  open, onClose, onSaved, initial,
}: {
  open: boolean; onClose: () => void; onSaved: () => void; initial: Company | null;
}) {
  const [form, setForm] = useState<typeof emptyForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (initial) {
      setForm({
        name: f(initial.name), cnpj: f(initial.cnpj), ie: f(initial.ie),
        endereco: f(initial.endereco), numero: f(initial.numero), bairro: f(initial.bairro),
        cidade: f(initial.cidade), uf: f(initial.uf), cep: f(initial.cep),
        telefone: f(initial.telefone), email: f(initial.email),
        banco: f(initial.banco), agencia: f(initial.agencia), conta: f(initial.conta),
        pix: f(initial.pix), representanteNome: f(initial.representanteNome),
        representanteNacionalidade: f(initial.representanteNacionalidade) || "BRASILEIRO",
        representanteEstadoCivil: f(initial.representanteEstadoCivil),
        representanteRg: f(initial.representanteRg), representanteRgOrgao: f(initial.representanteRgOrgao),
        representanteCpf: f(initial.representanteCpf), representanteCargo: f(initial.representanteCargo) || "PROPRIETÁRIO",
        representanteTelefone: f(initial.representanteTelefone),
        representanteEndereco: f(initial.representanteEndereco),
        validadeProposta: f(initial.validadeProposta) || "60",
      });
    } else {
      setForm(emptyForm);
    }
    setError("");
  }, [initial, open]);

  function inp(key: keyof typeof emptyForm) {
    return {
      value: form[key] ?? "",
      onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
        setForm((p) => ({ ...p, [key]: e.target.value })),
    };
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const method = initial ? "PATCH" : "POST";
      const body = initial ? { id: initial.id, ...form } : form;
      const res = await fetch("/api/companies", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const d = await res.json();
        setError(d.error ?? "Erro ao salvar");
        return;
      }
      onSaved();
      onClose();
    } catch {
      setError("Erro de conexão");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{initial ? "Editar empresa" : "Nova empresa"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid grid-cols-2 gap-3">

          <Section title="Dados da Empresa" />
          <Field label="Razão Social *" id="name" placeholder="Nome completo" inp={inp} />
          <Field label="CNPJ" id="cnpj" placeholder="00.000.000/0001-00" half inp={inp} />
          <Field label="I.E." id="ie" placeholder="Inscrição Estadual" half inp={inp} />
          <Field label="Endereço" id="endereco" placeholder="Rua, Av..." inp={inp} />
          <Field label="Número" id="numero" placeholder="1584" half inp={inp} />
          <Field label="Bairro" id="bairro" placeholder="Centro" half inp={inp} />
          <Field label="Cidade" id="cidade" placeholder="Cacoal" half inp={inp} />
          <Field label="UF" id="uf" placeholder="RO" half inp={inp} />
          <Field label="CEP" id="cep" placeholder="76963-856" half inp={inp} />
          <Field label="Telefone" id="telefone" placeholder="(69) 3441-5729" half inp={inp} />
          <Field label="E-mail" id="email" placeholder="contato@empresa.com.br" inp={inp} />

          <Section title="Dados Bancários" />
          <Field label="Banco (nome e código)" id="banco" placeholder="SICOOB – 756" inp={inp} />
          <Field label="Agência" id="agencia" placeholder="5024" half inp={inp} />
          <Field label="Conta Corrente" id="conta" placeholder="439.530-1" half inp={inp} />
          <Field label="Chave PIX" id="pix" placeholder="email, CPF, CNPJ ou telefone" inp={inp} />

          <Section title="Representante Legal" />
          <Field label="Nome" id="representanteNome" placeholder="Nome completo" inp={inp} />
          <Field label="Nacionalidade" id="representanteNacionalidade" placeholder="BRASILEIRO" half inp={inp} />
          <Field label="Estado Civil" id="representanteEstadoCivil" placeholder="SOLTEIRO" half inp={inp} />
          <Field label="RG" id="representanteRg" placeholder="936940" half inp={inp} />
          <Field label="Órgão Emissor RG" id="representanteRgOrgao" placeholder="SESDC RO" half inp={inp} />
          <Field label="CPF" id="representanteCpf" placeholder="000.000.000-00" half inp={inp} />
          <Field label="Cargo" id="representanteCargo" placeholder="PROPRIETÁRIO" half inp={inp} />
          <Field label="Telefone" id="representanteTelefone" placeholder="(69) 98477-2277" half inp={inp} />
          <Field label="Endereço" id="representanteEndereco" placeholder="Rua, número, bairro, CEP, cidade/UF" inp={inp} />

          <Section title="Proposta" />
          <Field label="Validade da proposta (dias)" id="validadeProposta" placeholder="60" half inp={inp} />

          {error && <p className="col-span-2 text-sm text-red-600">{error}</p>}
          <DialogFooter className="col-span-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Página ───────────────────────────────────────────────────────────────────

export default function CompaniesPage() {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Company | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/companies");
    const data = await res.json();
    setCompanies(data.companies || []);
  }

  useEffect(() => { load(); }, []);

  async function confirmDelete(c: Company) {
    if (!confirm(`Excluir "${c.name}"? Licitações vinculadas perderão o vínculo.`)) return;
    setDeleting(c.id);
    try {
      await fetch("/api/companies", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: c.id }),
      });
      await load();
    } finally {
      setDeleting(null);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Empresas"
        subtitle="Razões sociais que participam de licitações"
        breadcrumbs={[{ label: "Início", href: "/" }, { label: "Empresas" }]}
        actions={
          <Button className="gap-2" onClick={() => { setEditing(null); setModalOpen(true); }}>
            <Plus className="w-4 h-4" /> Nova empresa
          </Button>
        }
      />

      <Card>
        <CardHeader><CardTitle>Empresas cadastradas</CardTitle></CardHeader>
        <CardContent>
          {companies.length === 0 && (
            <div className="py-10 text-center text-slate-500">
              <Building2 className="w-8 h-8 mx-auto mb-2 text-slate-300" />
              <p className="mb-3">Nenhuma empresa cadastrada.</p>
              <Button variant="outline" onClick={() => { setEditing(null); setModalOpen(true); }}>
                <Plus className="w-4 h-4 mr-2" /> Adicionar empresa
              </Button>
            </div>
          )}
          {companies.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs font-medium uppercase tracking-wide text-slate-500 border-b">
                    <th className="pb-2 pr-4">Empresa</th>
                    <th className="pb-2 pr-4">CNPJ</th>
                    <th className="pb-2 pr-4">Cidade/UF</th>
                    <th className="pb-2 pr-4">Representante</th>
                    <th className="pb-2 pr-4">Status</th>
                    <th className="pb-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {companies.map((c) => (
                    <tr key={c.id} className="border-b last:border-0 hover:bg-slate-50">
                      <td className="py-2 pr-4">
                        <p className="font-medium">{c.name}</p>
                        {c.email && <p className="text-xs text-slate-500">{c.email}</p>}
                      </td>
                      <td className="py-2 pr-4 text-slate-600 font-mono text-xs">{c.cnpj ?? "—"}</td>
                      <td className="py-2 pr-4 text-slate-500">
                        {[c.cidade, c.uf].filter(Boolean).join("/") || "—"}
                      </td>
                      <td className="py-2 pr-4 text-slate-500">{c.representanteNome ?? "—"}</td>
                      <td className="py-2 pr-4">
                        <Badge className={c.isActive ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-500"}>
                          {c.isActive ? "Ativa" : "Inativa"}
                        </Badge>
                      </td>
                      <td className="py-2 flex items-center gap-1 justify-end">
                        <Button size="sm" variant="ghost" className="h-7 w-7 p-0" title="Editar"
                          onClick={() => { setEditing(c); setModalOpen(true); }}>
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                        <Button size="sm" variant="ghost"
                          className="h-7 w-7 p-0 text-red-500 hover:text-red-700 hover:bg-red-50"
                          title="Excluir" disabled={deleting === c.id}
                          onClick={() => confirmDelete(c)}>
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <CompanyModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSaved={load}
        initial={editing}
      />
    </div>
  );
}


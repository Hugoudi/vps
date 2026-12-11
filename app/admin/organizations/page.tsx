"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";

type OrgPlan = "FREE" | "PROFESSIONAL" | "EMPRESARIAL" | "PERSONALIZADO" | "PRO";
type OrgStatus = "TRIAL" | "ACTIVE" | "SUSPENDED" | "CANCELLED";

type Org = {
  id: string;
  name: string;
  slug: string;
  plan: OrgPlan;
  status: OrgStatus;
  trialEndsAt: string | null;
  maxUsers: number;
  maxBids: number;
  createdAt: string;
  _count: { users: number; bids: number };
};

const PLAN_COLORS: Record<OrgPlan, string> = {
  FREE: "bg-slate-100 text-slate-700 border-slate-200",
  PROFESSIONAL: "bg-blue-100 text-blue-700 border-blue-200",
  PRO: "bg-blue-100 text-blue-700 border-blue-200", // legado
  EMPRESARIAL: "bg-purple-100 text-purple-700 border-purple-200",
  PERSONALIZADO: "bg-amber-100 text-amber-700 border-amber-200",
};

const STATUS_COLORS: Record<OrgStatus, string> = {
  TRIAL: "bg-amber-100 text-amber-700 border-amber-200",
  ACTIVE: "bg-green-100 text-green-700 border-green-200",
  SUSPENDED: "bg-red-100 text-red-700 border-red-200",
  CANCELLED: "bg-slate-100 text-slate-500 border-slate-200",
};

function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  return Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86400000);
}

function toDateInputValue(dateStr: string | null): string {
  if (!dateStr) return "";
  return new Date(dateStr).toISOString().slice(0, 10);
}

export default function AdminOrganizationsPage() {
  const router = useRouter();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editValues, setEditValues] = useState<Partial<Org & { trialEndsAt: string }>>({});
  const [pwOrgId, setPwOrgId] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    fetch("/api/admin/organizations")
      .then((r) => {
        if (r.status === 403 || r.status === 401) { setForbidden(true); return null; }
        return r.json();
      })
      .then((data) => {
        if (data) setOrgs(data.organizations || []);
      })
      .finally(() => setLoading(false));
  }, []);

  const filtered = search.trim()
    ? orgs.filter((o) =>
        [o.name, o.slug, o.plan, o.status].join(" ").toLowerCase().includes(search.toLowerCase())
      )
    : orgs;

  const startEdit = (org: Org) => {
    setEditingId(org.id);
    setEditValues({
      plan: org.plan,
      status: org.status,
      trialEndsAt: toDateInputValue(org.trialEndsAt),
      maxUsers: org.maxUsers,
      maxBids: org.maxBids,
    });
  };

  const saveEdit = async (id: string) => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = { id, ...editValues };
      // convert date string back to ISO or null
      if (payload.trialEndsAt === "") payload.trialEndsAt = null;
      else if (typeof payload.trialEndsAt === "string") payload.trialEndsAt = new Date(payload.trialEndsAt).toISOString();

      const res = await fetch("/api/admin/organizations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) { alert(data.error || "Erro ao salvar"); return; }

      setOrgs((prev) => prev.map((o) => o.id === id ? { ...o, ...data.organization } : o));
      setEditingId(null);
    } finally {
      setSaving(false);
    }
  };

  const deleteOrg = async (id: string) => {
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/organizations?id=${id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) { alert(data.error || "Erro ao excluir"); return; }
      setOrgs((prev) => prev.filter((o) => o.id !== id));
      setDeleteId(null);
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <div className="p-8 text-slate-500">Carregando...</div>;
  if (forbidden) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
      <p className="text-2xl font-bold text-slate-700">Acesso negado</p>
      <p className="text-slate-500">Você precisa ser superadmin para acessar esta página.</p>
      <Button variant="outline" onClick={() => router.push("/")}>Voltar ao início</Button>
    </div>
  );

  return (
    <div className="space-y-5 max-w-7xl">
      <PageHeader
        title="Admin — Organizações"
        subtitle={`${orgs.length} organização${orgs.length !== 1 ? "s" : ""} cadastrada${orgs.length !== 1 ? "s" : ""}`}
        breadcrumbs={[{ label: "Início", href: "/" }, { label: "Admin" }, { label: "Organizações" }]}
      />

      <div className="max-w-sm">
        <Input
          placeholder="Buscar por nome, slug, plano, status..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="grid gap-4">
        {filtered.length === 0 && (
          <p className="text-slate-500 text-sm">Nenhuma organização encontrada.</p>
        )}
        {filtered.map((org) => {
          const isEditing = editingId === org.id;
          const trialDays = daysUntil(org.trialEndsAt);
          return (
            <Card key={org.id} className={cn(org.status === "SUSPENDED" && "border-red-300", org.status === "CANCELLED" && "opacity-60")}>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-base">{org.name}</CardTitle>
                    <p className="text-xs text-slate-400 mt-0.5">slug: {org.slug} · criado em {new Date(org.createdAt).toLocaleDateString("pt-BR")}</p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={cn("text-xs font-semibold px-2 py-0.5 rounded-full border", PLAN_COLORS[org.plan])}>{org.plan}</span>
                    <span className={cn("text-xs font-semibold px-2 py-0.5 rounded-full border", STATUS_COLORS[org.status])}>{org.status}</span>
                    {org.status === "TRIAL" && trialDays !== null && (
                      <span className={cn("text-xs px-2 py-0.5 rounded-full border", trialDays <= 3 ? "bg-red-50 text-red-700 border-red-200" : "bg-amber-50 text-amber-700 border-amber-200")}>
                        {trialDays < 0 ? "trial expirado" : `${trialDays}d restantes`}
                      </span>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {!isEditing ? (
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex flex-wrap gap-6 text-sm text-slate-600">
                      <span><strong>{org._count.users}</strong> usuário{org._count.users !== 1 ? "s" : ""} / máx {org.maxUsers}</span>
                      <span><strong>{org._count.bids}</strong> licitaçõe{org._count.bids !== 1 ? "s" : ""} / máx {org.maxBids >= 999999 ? "∞" : org.maxBids}</span>
                      {org.trialEndsAt && (
                        <span>trial até {new Date(org.trialEndsAt).toLocaleDateString("pt-BR")}</span>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => startEdit(org)}>Editar</Button>
                      <Button size="sm" variant="outline" onClick={() => { setPwOrgId(pwOrgId === org.id ? null : org.id); setNewPassword(""); setPwMsg(null); }}>🔑 Senha</Button>
                      <Button size="sm" variant="destructive" onClick={() => setDeleteId(org.id)}>Excluir</Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-slate-600">Plano</label>
                        <select
                          value={editValues.plan}
                          onChange={(e) => setEditValues((v) => ({ ...v, plan: e.target.value as OrgPlan }))}
                          className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                        >
                          <option value="FREE">FREE</option>
                          <option value="PROFESSIONAL">PROFESSIONAL</option>
                          <option value="EMPRESARIAL">EMPRESARIAL</option>
                          <option value="PERSONALIZADO">PERSONALIZADO</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-slate-600">Status</label>
                        <select
                          value={editValues.status}
                          onChange={(e) => setEditValues((v) => ({ ...v, status: e.target.value as OrgStatus }))}
                          className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                        >
                          <option value="TRIAL">TRIAL</option>
                          <option value="ACTIVE">ACTIVE</option>
                          <option value="SUSPENDED">SUSPENDED</option>
                          <option value="CANCELLED">CANCELLED</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-slate-600">Trial até</label>
                        <Input
                          type="date"
                          value={editValues.trialEndsAt || ""}
                          onChange={(e) => setEditValues((v) => ({ ...v, trialEndsAt: e.target.value }))}
                          className="h-8 text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-slate-600">Máx. usuários</label>
                        <Input
                          type="number"
                          min={1}
                          value={editValues.maxUsers ?? ""}
                          onChange={(e) => setEditValues((v) => ({ ...v, maxUsers: Number(e.target.value) }))}
                          className="h-8 text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-slate-600">Máx. licitações</label>
                        <Input
                          type="number"
                          min={1}
                          value={editValues.maxBids ?? ""}
                          onChange={(e) => setEditValues((v) => ({ ...v, maxBids: Number(e.target.value) }))}
                          className="h-8 text-sm"
                        />
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => saveEdit(org.id)} disabled={saving}>
                        {saving ? "Salvando..." : "Salvar"}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setEditingId(null)} disabled={saving}>
                        Cancelar
                      </Button>
                    </div>
                  </div>
                )}

                {/* Troca de senha inline */}
                {pwOrgId === org.id && (
                    <div className="mt-3 border-t border-slate-200 pt-3 space-y-2">
                      <p className="text-xs font-medium text-slate-600">Nova senha do usuário admin</p>
                      <div className="flex gap-2">
                        <Input
                          type="password"
                          placeholder="Mínimo 8 caracteres"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          className="h-8 text-sm max-w-xs"
                        />
                        <Button
                          size="sm"
                          disabled={pwSaving || newPassword.length < 8}
                          onClick={async () => {
                            setPwSaving(true); setPwMsg(null);
                            try {
                              const r = await fetch("/api/admin/organizations/reset-password", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ orgId: org.id, newPassword }),
                              });
                              const d = await r.json();
                              setPwMsg(r.ok ? { ok: true, text: "Senha alterada!" } : { ok: false, text: d.error ?? "Erro" });
                              if (r.ok) { setNewPassword(""); setTimeout(() => setPwOrgId(null), 2000); }
                            } finally { setPwSaving(false); }
                          }}
                        >
                          {pwSaving ? "..." : "Salvar"}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setPwOrgId(null)}>Cancelar</Button>
                      </div>
                      {pwMsg && (
                        <p className={`text-xs font-medium ${pwMsg.ok ? "text-green-600" : "text-red-600"}`}>{pwMsg.text}</p>
                      )}
                    </div>
                  )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Modal de confirmação de exclusão */}
      {deleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => !deleting && setDeleteId(null)}>
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-slate-900 mb-2">Excluir organização?</h3>
            <p className="text-sm text-slate-600 mb-1">
              Esta ação é <strong className="text-red-600">irreversível</strong>. Todos os dados serão permanentemente excluídos:
            </p>
            <ul className="text-xs text-slate-500 list-disc pl-5 mb-4 space-y-0.5">
              <li>Usuários e sessões</li>
              <li>Licitações, propostas e ATAs</li>
              <li>Itens, empenhos e contratos</li>
              <li>Keywords, notificações e alertas</li>
              <li>Configurações e relatórios</li>
            </ul>
            <div className="flex gap-2 justify-end">
              <Button size="sm" variant="outline" onClick={() => setDeleteId(null)} disabled={deleting}>Cancelar</Button>
              <Button size="sm" variant="destructive" onClick={() => deleteOrg(deleteId)} disabled={deleting}>
                {deleting ? "Excluindo..." : "Sim, excluir tudo"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

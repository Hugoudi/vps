"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";

type SecretRow = {
  id: string;
  key: string;
  category: string;
  notes: string | null;
  envStatus: "set" | "placeholder" | "missing";
  createdAt: string;
  updatedAt: string;
  lastRevealedAt: string | null;
  lastRevealBy: string | null;
  createdBy: string | null;
};

const ENV_BADGE: Record<SecretRow["envStatus"], { label: string; cls: string }> = {
  set: { label: "env ok", cls: "bg-green-100 text-green-700" },
  placeholder: { label: "env placeholder", cls: "bg-amber-100 text-amber-700" },
  missing: { label: "env ausente", cls: "bg-red-100 text-red-700" },
};

export default function AdminSecretsPage() {
  const router = useRouter();
  const [secrets, setSecrets] = useState<SecretRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [form, setForm] = useState({ key: "", value: "", category: "geral", notes: "" });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    fetch("/api/admin/secrets")
      .then((r) => {
        if (r.status === 401 || r.status === 403) { setForbidden(true); return null; }
        return r.json();
      })
      .then((d) => d && setSecrets(d.secrets))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  const reveal = async (id: string) => {
    const r = await fetch(`/api/admin/secrets/${id}/reveal`, { method: "POST" });
    if (!r.ok) return;
    const { value } = await r.json();
    setRevealed((p) => ({ ...p, [id]: value }));
    await navigator.clipboard.writeText(value).catch(() => {});
  };

  const save = async () => {
    setSaving(true);
    setMsg(null);
    const r = await fetch("/api/admin/secrets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    setSaving(false);
    if (r.ok) {
      setForm({ key: "", value: "", category: "geral", notes: "" });
      setMsg("Salvo.");
      load();
    } else {
      const d = await r.json().catch(() => ({}));
      setMsg(d.error ?? "Erro ao salvar");
    }
  };

  const remove = async (id: string, key: string) => {
    if (!confirm(`Remover ${key} do cofre?`)) return;
    await fetch(`/api/admin/secrets?id=${id}`, { method: "DELETE" });
    load();
  };

  if (loading) return <div className="p-8 text-slate-500">Carregando cofre...</div>;
  if (forbidden) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
      <p className="text-2xl font-bold text-slate-700">Acesso negado</p>
      <p className="text-slate-500">Você precisa ser superadmin para acessar esta página.</p>
      <Button variant="outline" onClick={() => router.push("/")}>Voltar ao início</Button>
    </div>
  );

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        title="Cofre de Secrets"
        subtitle="Credenciais criptografadas (AES-256-GCM). Valores nunca saem em listagem — só sob demanda e auditado."
        breadcrumbs={[{ label: "Início", href: "/" }, { label: "Admin", href: "/admin" }, { label: "Secrets" }]}
        actions={<Button variant="outline" size="sm" onClick={() => router.push("/admin")}>← Dashboard</Button>}
      />

      <Card>
        <CardHeader><CardTitle className="text-base">Novo secret</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              className="border rounded-md px-3 py-2 text-sm font-mono"
              placeholder="CHAVE_EXEMPLO"
              value={form.key}
              onChange={(e) => setForm({ ...form, key: e.target.value.toUpperCase() })}
            />
            <input
              className="border rounded-md px-3 py-2 text-sm"
              placeholder="categoria (ex.: pagamentos, email, ia)"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            />
          </div>
          <input
            className="border rounded-md px-3 py-2 text-sm font-mono w-full"
            type="password"
            placeholder="valor do secret"
            value={form.value}
            onChange={(e) => setForm({ ...form, value: e.target.value })}
          />
          <input
            className="border rounded-md px-3 py-2 text-sm w-full"
            placeholder="notas (onde gerar, pra que serve) — opcional"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
          <div className="flex items-center gap-3">
            <Button size="sm" disabled={saving || !form.key || !form.value} onClick={save}>
              {saving ? "Salvando..." : "Salvar no cofre"}
            </Button>
            {msg && <span className="text-sm text-slate-500">{msg}</span>}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">{secrets.length} secrets guardados</CardTitle></CardHeader>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-slate-500">
                <th className="px-4 py-2 font-medium">Chave</th>
                <th className="px-4 py-2 font-medium">Categoria</th>
                <th className="px-4 py-2 font-medium">env</th>
                <th className="px-4 py-2 font-medium">Valor</th>
                <th className="px-4 py-2 font-medium">Último reveal</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {secrets.map((s) => {
                const badge = ENV_BADGE[s.envStatus];
                const shown = revealed[s.id];
                return (
                  <tr key={s.id} className="border-b last:border-0">
                    <td className="px-4 py-2 font-mono text-xs">
                      {s.key}
                      {s.notes && <div className="text-slate-400 font-sans">{s.notes}</div>}
                    </td>
                    <td className="px-4 py-2 text-slate-500">{s.category}</td>
                    <td className="px-4 py-2">
                      <span className={cn("text-xs px-2 py-0.5 rounded-full", badge.cls)}>{badge.label}</span>
                    </td>
                    <td className="px-4 py-2 font-mono text-xs max-w-[260px] truncate">
                      {shown ?? "••••••••••••"}
                    </td>
                    <td className="px-4 py-2 text-xs text-slate-400">
                      {s.lastRevealedAt ? `${new Date(s.lastRevealedAt).toLocaleString("pt-BR")}${s.lastRevealBy ? ` · ${s.lastRevealBy}` : ""}` : "nunca"}
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      <Button variant="outline" size="sm" onClick={() => reveal(s.id)}>
                        {shown ? "Revelar de novo" : "Revelar"}
                      </Button>{" "}
                      <Button variant="outline" size="sm" className="text-red-600" onClick={() => remove(s.id, s.key)}>
                        ✕
                      </Button>
                    </td>
                  </tr>
                );
              })}
              {secrets.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">Cofre vazio — adicione o primeiro secret acima.</td></tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

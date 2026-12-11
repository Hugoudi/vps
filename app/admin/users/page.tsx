"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";

type UserRole = "ADMIN" | "GERENTE" | "USUARIO" | "VISUALIZADOR";

type User = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  isActive: boolean;
  isSuperAdmin: boolean;
  createdAt: string;
  lastSeenAt: string | null;
  emailVerifiedAt: string | null;
  organizationId: string | null;
  organization: { id: string; name: string; slug: string; plan: string; status: string } | null;
};

type Pagination = { page: number; totalPages: number; totalItems: number; perPage: number };

const ROLE_COLORS: Record<UserRole, string> = {
  ADMIN: "bg-purple-100 text-purple-700 border-purple-200",
  GERENTE: "bg-blue-100 text-blue-700 border-blue-200",
  USUARIO: "bg-slate-100 text-slate-700 border-slate-200",
  VISUALIZADOR: "bg-slate-50 text-slate-500 border-slate-200",
};

function timeAgo(dateStr: string | null): string {
  if (!dateStr) return "nunca";
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "agora";
  if (mins < 60) return `há ${mins}min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `há ${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `há ${days}d`;
}

export default function AdminUsersPage() {
  const router = useRouter();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<UserRole | "ALL">("ALL");
  const [pagination, setPagination] = useState<Pagination>({ page: 1, totalPages: 1, totalItems: 0, perPage: 25 });
  const [page, setPage] = useState(1);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValues, setEditValues] = useState<Partial<User & { newPassword: string }>>({});
  const [saving, setSaving] = useState(false);
  const [checkUserResult, setCheckUserResult] = useState<Record<string, unknown> | null>(null);
  const [checkUserEmail, setCheckUserEmail] = useState("");
  const [checkLoading, setCheckLoading] = useState(false);

  const load = useCallback((p: number, s: string, r: UserRole | "ALL") => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(p) });
    if (s.trim()) params.set("search", s.trim());
    if (r !== "ALL") params.set("role", r);
    fetch(`/api/admin/users?${params}`)
      .then((res) => {
        if (res.status === 403 || res.status === 401) { setForbidden(true); return null; }
        return res.json();
      })
      .then((data) => {
        if (!data) return;
        setUsers(data.users);
        setPagination(data.pagination);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(1, "", "ALL"); }, [load]);

  const handleSearch = () => {
    setPage(1);
    load(1, search, roleFilter);
  };

  const handleRoleFilter = (r: UserRole | "ALL") => {
    setRoleFilter(r);
    setPage(1);
    load(1, search, r);
  };

  const handlePageChange = (newPage: number) => {
    setPage(newPage);
    load(newPage, search, roleFilter);
  };

  const startEdit = (user: User) => {
    setEditingId(user.id);
    setEditValues({ name: user.name, email: user.email, role: user.role, isActive: user.isActive, newPassword: "" });
  };

  const saveEdit = async (id: string) => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = { id };
      if (editValues.name !== undefined) payload.name = editValues.name;
      if (editValues.email !== undefined) payload.email = editValues.email;
      if (editValues.role !== undefined) payload.role = editValues.role;
      if (editValues.isActive !== undefined) payload.isActive = editValues.isActive;
      if (editValues.newPassword && editValues.newPassword.length >= 8) {
        payload.newPassword = editValues.newPassword;
      }

      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) { alert(data.error || "Erro ao salvar"); return; }

      setUsers((prev) => prev.map((u) => u.id === id ? { ...u, ...data.user } : u));
      setEditingId(null);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (user: User) => {
    if (!confirm(`Excluir ${user.email}?\n\nOs dados pessoais serão removidos (LGPD).\nO usuário não receberá mais emails.\n\nEsta ação NÃO pode ser desfeita.`)) {
      return;
    }
    try {
      const res = await fetch(`/api/admin/users?id=${user.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) { alert(data.error || "Erro ao excluir"); return; }
      setUsers((prev) => prev.filter((u) => u.id !== user.id));
    } catch {
      alert("Erro ao excluir usuário");
    }
  };

  const runCheckUser = async () => {
    if (!checkUserEmail.trim()) return;
    setCheckLoading(true);
    setCheckUserResult(null);
    try {
      const res = await fetch(`/api/admin/check-user?email=${encodeURIComponent(checkUserEmail.trim())}`);
      const data = await res.json();
      setCheckUserResult(data);
    } finally {
      setCheckLoading(false);
    }
  };

  if (loading && users.length === 0) return <div className="p-8 text-slate-500">Carregando usuários...</div>;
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
        title="Admin — Usuários"
        subtitle={`${pagination.totalItems} usuário${pagination.totalItems !== 1 ? "s" : ""} no total`}
        breadcrumbs={[
          { label: "Início", href: "/" },
          { label: "Admin", href: "/admin" },
          { label: "Usuários" },
        ]}
      />

      {/* Diagnóstico de usuário (check-user) */}
      <Card className="border-slate-200">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">🔍 Diagnóstico de Usuário</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex gap-2">
            <Input
              placeholder="email do usuário..."
              value={checkUserEmail}
              onChange={(e) => setCheckUserEmail(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && runCheckUser()}
              className="max-w-xs h-8 text-sm"
            />
            <Button size="sm" onClick={runCheckUser} disabled={checkLoading || !checkUserEmail.trim()}>
              {checkLoading ? "Verificando..." : "Diagnosticar"}
            </Button>
          </div>
          {checkUserResult && (
            <div className={cn(
              "rounded-lg border p-3 text-sm space-y-1",
              (checkUserResult as Record<string, unknown>).exists ? "bg-green-50 border-green-200" : "bg-red-50 border-red-200"
            )}>
              {(checkUserResult as Record<string, unknown>).exists ? (
                <>
                  <p><strong>{String((checkUserResult as Record<string, unknown>).name)}</strong> — {String((checkUserResult as Record<string, unknown>).email)}</p>
                  <p className="text-xs text-slate-600">Ativo: {String((checkUserResult as Record<string, unknown>).isActive)} · Email verificado: {String((checkUserResult as Record<string, unknown>).emailVerified)}</p>
                  <p className="text-xs text-slate-600">Senha: {String((checkUserResult as Record<string, unknown>).hasPassword)} · Hash bcrypt: {String((checkUserResult as Record<string, unknown>).isBcryptHash)}</p>
                  <p className="text-xs text-slate-600">Org: {((checkUserResult as Record<string, { name?: string }>).organization)?.name ?? "—"}</p>
                  <p className="text-xs font-medium text-slate-700 mt-1">📋 {String((checkUserResult as Record<string, unknown>).diagnosis)}</p>
                </>
              ) : (
                <p className="text-red-700">{String((checkUserResult as Record<string, unknown>).diagnosis)}</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Filtros */}
      <div className="flex flex-wrap gap-3">
        <Input
          placeholder="Buscar por nome ou email..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleSearch()}
          className="w-64 h-8 text-sm"
        />
        <Button size="sm" variant="outline" onClick={handleSearch}>Buscar</Button>
        <div className="flex gap-1.5">
          {(["ALL", "ADMIN", "GERENTE", "USUARIO", "VISUALIZADOR"] as const).map((r) => (
            <button
              key={r}
              onClick={() => handleRoleFilter(r)}
              className={cn(
                "text-xs px-2.5 py-1 rounded-full border font-medium transition-colors",
                roleFilter === r ? "bg-slate-800 text-white border-slate-800" : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
              )}
            >
              {r === "ALL" ? "Todos" : r}
            </button>
          ))}
        </div>
      </div>

      {/* Tabela de usuários */}
      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-slate-50 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">
                  <th className="px-4 py-2.5">Nome / Email</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Organização</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Última atividade</th>
                  <th className="px-4 py-2.5">Criado em</th>
                  <th className="px-4 py-2.5"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400 text-sm">
                      Nenhum usuário encontrado.
                    </td>
                  </tr>
                )}
                {users.map((user) => {
                  const isEditing = editingId === user.id;
                  return (
                    <tr key={user.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        {!isEditing ? (
                          <>
                            <p className="font-medium text-slate-900">
                              {user.name}
                              {user.isSuperAdmin && <span className="ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 border border-amber-200">SUPERADMIN</span>}
                            </p>
                            <p className="text-xs text-slate-400">{user.email}</p>
                          </>
                        ) : (
                          <div className="space-y-1">
                            <Input
                              value={editValues.name ?? ""}
                              onChange={(e) => setEditValues((v) => ({ ...v, name: e.target.value }))}
                              className="h-7 text-sm"
                            />
                            <Input
                              value={editValues.email ?? ""}
                              onChange={(e) => setEditValues((v) => ({ ...v, email: e.target.value }))}
                              className="h-7 text-sm"
                            />
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {!isEditing ? (
                          <span className={cn("text-xs font-semibold px-2 py-0.5 rounded-full border", ROLE_COLORS[user.role])}>
                            {user.role}
                          </span>
                        ) : (
                          <select
                            value={editValues.role ?? user.role}
                            onChange={(e) => setEditValues((v) => ({ ...v, role: e.target.value as UserRole }))}
                            className="w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
                          >
                            <option value="ADMIN">ADMIN</option>
                            <option value="GERENTE">GERENTE</option>
                            <option value="USUARIO">USUARIO</option>
                            <option value="VISUALIZADOR">VISUALIZADOR</option>
                          </select>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {user.organization ? (
                          <div>
                            <p className="font-medium text-slate-800 text-xs">{user.organization.name}</p>
                            <p className="text-[10px] text-slate-400">{user.organization.slug} · {user.organization.plan}</p>
                          </div>
                        ) : (
                          <span className="text-slate-400 text-xs">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {!isEditing ? (
                          <span className={cn(
                            "text-xs font-semibold px-2 py-0.5 rounded-full border",
                            user.isActive ? "bg-green-100 text-green-700 border-green-200" : "bg-red-100 text-red-700 border-red-200"
                          )}>
                            {user.isActive ? "Ativo" : "Inativo"}
                          </span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => setEditValues((v) => ({ ...v, isActive: !v.isActive }))}
                              className={cn(
                                "text-xs px-2.5 py-1 rounded-full border font-medium",
                                editValues.isActive ? "bg-green-100 text-green-700 border-green-200" : "bg-red-100 text-red-700 border-red-200"
                              )}
                            >
                              {editValues.isActive ? "Ativo" : "Inativo"}
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">{timeAgo(user.lastSeenAt)}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">{new Date(user.createdAt).toLocaleDateString("pt-BR")}</td>
                      <td className="px-4 py-3">
                        {!isEditing ? (
                          <div className="flex gap-1">
                            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => startEdit(user)}>
                              Editar
                            </Button>
                            {!user.isSuperAdmin && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 text-xs text-red-600 hover:text-red-700 hover:bg-red-50"
                                onClick={() => handleDelete(user)}
                              >
                                Excluir
                              </Button>
                            )}
                          </div>
                        ) : (
                          <div className="flex gap-1">
                            <Button size="sm" className="h-7 text-xs" onClick={() => saveEdit(user.id)} disabled={saving}>
                              {saving ? "..." : "Salvar"}
                            </Button>
                            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setEditingId(null)} disabled={saving}>
                              Cancelar
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {editingId && (
                  <tr className="border-t-2 border-slate-200 bg-slate-50">
                    <td colSpan={7} className="px-4 py-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-slate-600">Nova senha:</span>
                        <Input
                          type="password"
                          placeholder="Mínimo 8 caracteres (deixe vazio para não alterar)"
                          value={editValues.newPassword ?? ""}
                          onChange={(e) => setEditValues((v) => ({ ...v, newPassword: e.target.value }))}
                          className="h-7 text-sm max-w-xs"
                        />
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Paginação */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center gap-2 justify-end">
          <Button
            variant="outline" size="sm"
            disabled={page <= 1 || loading}
            onClick={() => handlePageChange(page - 1)}
          >
            Anterior
          </Button>
          <span className="text-sm text-slate-500">
            {page} / {pagination.totalPages}
          </span>
          <Button
            variant="outline" size="sm"
            disabled={page >= pagination.totalPages || loading}
            onClick={() => handlePageChange(page + 1)}
          >
            Próxima
          </Button>
        </div>
      )}
    </div>
  );
}

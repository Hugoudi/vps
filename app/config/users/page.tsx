'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Copy, RefreshCw, Eye } from "lucide-react";

type UserRole = "ADMIN" | "GERENTE" | "USUARIO" | "VISUALIZADOR";

interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  canViewBids: boolean;
  canCreateBids: boolean;
  canEditBids: boolean;
  canDeleteBids: boolean;
  canViewProposals: boolean;
  canCreateProposals: boolean;
  canEditProposals: boolean;
  canDeleteProposals: boolean;
  canViewAtas: boolean;
  canCreateAtas: boolean;
  canEditAtas: boolean;
  canDeleteAtas: boolean;
  canViewCommitments: boolean;
  canCreateCommitments: boolean;
  canEditCommitments: boolean;
  canDeleteCommitments: boolean;
  canAccessConfig: boolean;
  canManageUsers: boolean;
  extensionApiToken: string | null;
  canViewHomeBids: boolean;
  canViewHomeAtas: boolean;
  canViewHomeProposals: boolean;
  canViewHomeCommitments: boolean;
  canViewHomeExpiredAtas: boolean;
  canViewHomeExpiringSoonAtas: boolean;
  canViewHomePinnedReports: boolean;
}

const defaultFormData = {
  name: '',
  email: '',
  password: '',
  role: 'USUARIO' as UserRole,
  isActive: true,
  canViewBids: true,
  canCreateBids: false,
  canEditBids: false,
  canDeleteBids: false,
  canViewProposals: true,
  canCreateProposals: false,
  canEditProposals: false,
  canDeleteProposals: false,
  canViewAtas: true,
  canCreateAtas: false,
  canEditAtas: false,
  canDeleteAtas: false,
  canViewCommitments: true,
  canCreateCommitments: false,
  canEditCommitments: false,
  canDeleteCommitments: false,
  canAccessConfig: false,
  canManageUsers: false,
  canViewHomeBids: true,
  canViewHomeAtas: true,
  canViewHomeProposals: true,
  canViewHomeCommitments: true,
  canViewHomeExpiredAtas: true,
  canViewHomeExpiringSoonAtas: true,
  canViewHomePinnedReports: true,
};

export default function UsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [tokenByUser, setTokenByUser] = useState<Record<string, string | null>>({});
  const [tokenLoading, setTokenLoading] = useState<string | null>(null);
  const [tokenCopied, setTokenCopied] = useState<string | null>(null);
  const [formData, setFormData] = useState(defaultFormData);

  useEffect(() => {
    fetchUsers();
  }, []);

  const regenerateToken = async (userId: string) => {
    setTokenLoading(userId);
    const res = await fetch(`/api/users/${userId}/extension-token`, { method: 'POST' });
    const data = await res.json();
    setTokenByUser(prev => ({ ...prev, [userId]: data.token }));
    // Atualiza também na lista de usuários
    setUsers(prev => prev.map(u => u.id === userId ? { ...u, extensionApiToken: data.token } : u));
    setTokenLoading(null);
  };

  const viewToken = async (userId: string) => {
    setTokenLoading(userId);
    const res = await fetch(`/api/users/${userId}/extension-token`);
    const data = await res.json();
    setTokenByUser(prev => ({ ...prev, [userId]: data.token }));
    setTokenLoading(null);
  };

  const copyToken = async (userId: string, token: string) => {
    await navigator.clipboard.writeText(token);
    setTokenCopied(userId);
    setTimeout(() => setTokenCopied(null), 2000);
  };

  const fetchUsers = async () => {
    try {
      const res = await fetch('/api/users');
      const data = await res.json();
      setUsers(data.users || []);
    } catch (error) {
      console.error('Erro ao buscar usuários:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleCheckboxChange = (field: keyof typeof defaultFormData) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({ ...formData, [field]: e.target.checked });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      const url = editingUser ? `/api/users/${editingUser.id}` : '/api/users';
      const method = editingUser ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      if (!res.ok) {
        const errorBody = await res.json().catch(() => null);
        const message = errorBody?.error || 'Erro ao salvar usuário';
        throw new Error(message);
      }

      alert(editingUser ? 'Usuário atualizado!' : 'Usuário criado!');
      setShowForm(false);
      setEditingUser(null);
      setFormData(defaultFormData);
      fetchUsers();
    } catch (error) {
      console.error(error);
      alert(error instanceof Error ? error.message : 'Erro ao salvar usuário');
    }
  };

  const handleEdit = (user: User) => {
    setEditingUser(user);
    setFormData({
      ...defaultFormData,
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      canViewBids: user.canViewBids,
      canCreateBids: user.canCreateBids,
      canEditBids: user.canEditBids,
      canDeleteBids: user.canDeleteBids,
      canViewProposals: user.canViewProposals,
      canCreateProposals: user.canCreateProposals,
      canEditProposals: user.canEditProposals,
      canDeleteProposals: user.canDeleteProposals,
      canViewAtas: user.canViewAtas,
      canCreateAtas: user.canCreateAtas,
      canEditAtas: user.canEditAtas,
      canDeleteAtas: user.canDeleteAtas,
      canViewCommitments: user.canViewCommitments,
      canCreateCommitments: user.canCreateCommitments,
      canEditCommitments: user.canEditCommitments,
      canDeleteCommitments: user.canDeleteCommitments,
      canAccessConfig: user.canAccessConfig,
      canManageUsers: user.canManageUsers,
      canViewHomeBids: user.canViewHomeBids,
      canViewHomeAtas: user.canViewHomeAtas,
      canViewHomeProposals: user.canViewHomeProposals,
      canViewHomeCommitments: user.canViewHomeCommitments,
      canViewHomeExpiredAtas: user.canViewHomeExpiredAtas,
      canViewHomeExpiringSoonAtas: user.canViewHomeExpiringSoonAtas,
      canViewHomePinnedReports: user.canViewHomePinnedReports,
    });
    setShowForm(true);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Tem certeza que deseja excluir este usuário?')) return;

    try {
      const res = await fetch(`/api/users/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Erro ao excluir');
      alert('Usuário excluído!');
      fetchUsers();
    } catch (error) {
      alert('Erro ao excluir usuário');
    }
  };

  if (loading) return <div className="p-6">Carregando...</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold text-slate-900">Gerenciamento de Usuários</h1>
          <p className="text-sm text-slate-600 mt-1">Crie e gerencie usuários</p>
        </div>
        {!showForm && (
          <Button onClick={() => { setShowForm(true); setEditingUser(null); }}>
            + Novo Usuário
          </Button>
        )}
      </div>

      {showForm && (
        <Card>
          <CardHeader>
            <CardTitle>{editingUser ? 'Editar Usuário' : 'Novo Usuário'}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium mb-2">Nome *</label>
                  <Input
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">E-mail *</label>
                  <Input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">Perfil</label>
                  <select
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                    value={formData.role}
                    onChange={(e) => setFormData({ ...formData, role: e.target.value as UserRole })}
                  >
                    <option value="ADMIN">ADMIN</option>
                    <option value="GERENTE">GERENTE</option>
                    <option value="USUARIO">USUARIO</option>
                    <option value="VISUALIZADOR">VISUALIZADOR</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-2">
                    Senha {editingUser && '(deixe em branco para manter)'}
                  </label>
                  <Input
                    type="password"
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    required={!editingUser}
                  />
                </div>

                <div className="flex items-center gap-2 mt-2">
                  <input
                    type="checkbox"
                    checked={formData.isActive}
                    onChange={handleCheckboxChange('isActive')}
                  />
                  <label className="text-sm font-medium">Usuário ativo</label>
                </div>
              </div>

              <div className="mt-6">
                <h3 className="text-sm font-semibold mb-3">Permissões</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canViewBids} onChange={handleCheckboxChange('canViewBids')} /> Ver Licitações</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canCreateBids} onChange={handleCheckboxChange('canCreateBids')} /> Criar Licitações</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canEditBids} onChange={handleCheckboxChange('canEditBids')} /> Editar Licitações</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canDeleteBids} onChange={handleCheckboxChange('canDeleteBids')} /> Excluir Licitações</label>

                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canViewProposals} onChange={handleCheckboxChange('canViewProposals')} /> Ver Propostas</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canCreateProposals} onChange={handleCheckboxChange('canCreateProposals')} /> Criar Propostas</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canEditProposals} onChange={handleCheckboxChange('canEditProposals')} /> Editar Propostas</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canDeleteProposals} onChange={handleCheckboxChange('canDeleteProposals')} /> Excluir Propostas</label>

                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canViewAtas} onChange={handleCheckboxChange('canViewAtas')} /> Ver ATAs</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canCreateAtas} onChange={handleCheckboxChange('canCreateAtas')} /> Criar ATAs</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canEditAtas} onChange={handleCheckboxChange('canEditAtas')} /> Editar ATAs</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canDeleteAtas} onChange={handleCheckboxChange('canDeleteAtas')} /> Excluir ATAs</label>

                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canViewCommitments} onChange={handleCheckboxChange('canViewCommitments')} /> Ver Empenhos</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canCreateCommitments} onChange={handleCheckboxChange('canCreateCommitments')} /> Criar Empenhos</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canEditCommitments} onChange={handleCheckboxChange('canEditCommitments')} /> Editar Empenhos</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canDeleteCommitments} onChange={handleCheckboxChange('canDeleteCommitments')} /> Excluir Empenhos</label>

                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canAccessConfig} onChange={handleCheckboxChange('canAccessConfig')} /> Acessar Configuração</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canManageUsers} onChange={handleCheckboxChange('canManageUsers')} /> Gerenciar Usuários</label>
                </div>

                <h3 className="text-sm font-semibold mt-6 mb-3">Permissões da Tela Principal</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canViewHomeBids} onChange={handleCheckboxChange('canViewHomeBids')} /> Ver card Licitações</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canViewHomeAtas} onChange={handleCheckboxChange('canViewHomeAtas')} /> Ver card ATAs</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canViewHomeProposals} onChange={handleCheckboxChange('canViewHomeProposals')} /> Ver card Propostas</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canViewHomeCommitments} onChange={handleCheckboxChange('canViewHomeCommitments')} /> Ver card Empenhos</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canViewHomeExpiredAtas} onChange={handleCheckboxChange('canViewHomeExpiredAtas')} /> Ver ATAs Vencidas</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canViewHomeExpiringSoonAtas} onChange={handleCheckboxChange('canViewHomeExpiringSoonAtas')} /> Ver ATAs Vencendo em Breve</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={formData.canViewHomePinnedReports} onChange={handleCheckboxChange('canViewHomePinnedReports')} /> Ver Relatórios Fixados</label>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 mt-4">
                <Button type="submit" className="w-full sm:w-auto">
                  {editingUser ? 'Salvar Alterações' : 'Criar Usuário'}
                </Button>
                <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => { setShowForm(false); setEditingUser(null); }}>
                  Cancelar
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Usuários</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200">
              <thead>
                <tr>
                  <th className="px-4 py-2 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Nome</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">E-mail</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Perfil</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Ativo</th>
                  <th className="px-4 py-2 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">Token Extensão</th>
                  <th className="px-4 py-2"></th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-slate-200">
                {users.map((user) => {
                  const token = tokenByUser[user.id] !== undefined ? tokenByUser[user.id] : user.extensionApiToken;
                  const isLoading = tokenLoading === user.id;
                  const isCopied = tokenCopied === user.id;
                  return (
                    <tr key={user.id}>
                      <td className="px-4 py-2 whitespace-nowrap">{user.name}</td>
                      <td className="px-4 py-2 whitespace-nowrap">{user.email}</td>
                      <td className="px-4 py-2 whitespace-nowrap">{user.role}</td>
                      <td className="px-4 py-2 whitespace-nowrap">{user.isActive ? 'Sim' : 'Não'}</td>
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-1 min-w-[260px]">
                          <Input
                            readOnly
                            value={token ?? '—'}
                            className="font-mono text-xs h-7 w-40"
                            title={token ?? 'Sem token'}
                          />
                          {token && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2"
                              onClick={() => copyToken(user.id, token)}
                              title="Copiar token"
                            >
                              <Copy className="h-3 w-3" />
                              {isCopied ? 'Ok' : ''}
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2"
                            onClick={() => viewToken(user.id)}
                            disabled={isLoading}
                            title="Ver token"
                          >
                            <Eye className="h-3 w-3" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2"
                            onClick={() => regenerateToken(user.id)}
                            disabled={isLoading}
                            title={token ? 'Regenerar token' : 'Gerar token'}
                          >
                            <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
                          </Button>
                        </div>
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap text-right">
                        <Button size="sm" variant="outline" onClick={() => handleEdit(user)}>
                          Editar
                        </Button>
                        <Button size="sm" variant="destructive" className="ml-2" onClick={() => handleDelete(user.id)}>
                          Excluir
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

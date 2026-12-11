"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";

type LogEntry = {
  id: string;
  createdAt: string;
  action: string;
  entityType: string;
  entityId: string;
  description: string | null;
  ipAddress: string | null;
  userId: string | null;
  organizationId: string | null;
  user: { name: string | null; email: string | null } | null;
  organization: { name: string; slug: string } | null;
};

const ACTION_COLORS: Record<string, string> = {
  USER_LOGIN:          "bg-green-100 text-green-700",
  USER_LOGOUT:         "bg-slate-100 text-slate-600",
  USER_CREATED:        "bg-blue-100 text-blue-700",
  USER_UPDATED:        "bg-blue-50 text-blue-600",
  USER_DELETED:        "bg-red-100 text-red-700",
  BID_CREATED:         "bg-indigo-100 text-indigo-700",
  BID_UPDATED:         "bg-indigo-50 text-indigo-600",
  BID_DELETED:         "bg-red-50 text-red-600",
  PROPOSAL_CREATED:    "bg-violet-100 text-violet-700",
  PROPOSAL_UPDATED:    "bg-violet-50 text-violet-600",
  PROPOSAL_DELETED:    "bg-red-50 text-red-600",
  ATA_CREATED:         "bg-teal-100 text-teal-700",
  ATA_UPDATED:         "bg-teal-50 text-teal-600",
  ATA_DELETED:         "bg-red-50 text-red-600",
  IMPORT_STARTED:      "bg-amber-100 text-amber-700",
  IMPORT_COMPLETED:    "bg-green-100 text-green-700",
  IMPORT_FAILED:       "bg-red-100 text-red-700",
  CONFIG_UPDATED:      "bg-orange-100 text-orange-700",
  OTHER:               "bg-slate-100 text-slate-600",
};

const ALL_ACTIONS = [
  "BID_CREATED","BID_UPDATED","BID_DELETED",
  "PROPOSAL_CREATED","PROPOSAL_UPDATED","PROPOSAL_DELETED",
  "ATA_CREATED","ATA_UPDATED","ATA_DELETED",
  "COMMITMENT_CREATED","COMMITMENT_UPDATED","COMMITMENT_DELETED",
  "USER_LOGIN","USER_LOGOUT","USER_CREATED","USER_UPDATED","USER_DELETED",
  "CONFIG_UPDATED","IMPORT_STARTED","IMPORT_COMPLETED","IMPORT_FAILED","OTHER",
];

function fmt(dateStr: string) {
  return new Date(dateStr).toLocaleString("pt-BR", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
}

export default function AdminAuditLogsPage() {
  const router = useRouter();
  const [logs, setLogs]         = useState<LogEntry[]>([]);
  const [total, setTotal]       = useState(0);
  const [pages, setPages]       = useState(1);
  const [page, setPage]         = useState(1);
  const [loading, setLoading]   = useState(true);
  const [forbidden, setForbidden] = useState(false);

  const [filterAction, setFilterAction] = useState("");
  const [filterUser, setFilterUser]     = useState("");
  const [filterOrg, setFilterOrg]       = useState("");

  const load = useCallback(async (p = 1) => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(p) });
    if (filterAction) params.set("action", filterAction);
    if (filterOrg)    params.set("orgId", filterOrg);

    const res = await fetch(`/api/admin/audit-logs?${params}`);
    if (res.status === 403 || res.status === 401) { setForbidden(true); setLoading(false); return; }
    const data = await res.json();

    let rows: LogEntry[] = data.logs || [];
    if (filterUser.trim()) {
      const q = filterUser.toLowerCase();
      rows = rows.filter(
        (l) => l.user?.name?.toLowerCase().includes(q) || l.user?.email?.toLowerCase().includes(q)
      );
    }

    setLogs(rows);
    setTotal(data.total);
    setPages(data.pages);
    setPage(p);
    setLoading(false);
  }, [filterAction, filterOrg, filterUser]);

  useEffect(() => { load(1); }, [load]);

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
        title="Logs do Sistema"
        subtitle={`${total.toLocaleString("pt-BR")} registro${total !== 1 ? "s" : ""} no total`}
        breadcrumbs={[
          { label: "Início", href: "/" },
          { label: "Admin" },
          { label: "Logs do Sistema" },
        ]}
      />

      {/* Filtros */}
      <div className="flex flex-wrap gap-3">
        <Input
          placeholder="Filtrar por usuário (nome ou e-mail)..."
          value={filterUser}
          onChange={(e) => setFilterUser(e.target.value)}
          className="w-64"
        />
        <Input
          placeholder="ID da organização..."
          value={filterOrg}
          onChange={(e) => setFilterOrg(e.target.value)}
          className="w-64"
        />
        <select
          value={filterAction}
          onChange={(e) => setFilterAction(e.target.value)}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">Todas as ações</option>
          {ALL_ACTIONS.map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>
        <Button variant="outline" size="sm" onClick={() => load(1)}>
          Atualizar
        </Button>
        <Button variant="outline" size="sm" onClick={() => {
          const params = new URLSearchParams();
          if (filterAction) params.set("action", filterAction);
          if (filterOrg) params.set("orgId", filterOrg);
          window.open(`/api/admin/export/audit-logs?${params}`, "_blank");
        }}>
          📥 Exportar CSV
        </Button>
      </div>

      {/* Tabela */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium text-slate-500">
            {loading ? "Carregando..." : `${logs.length} linha${logs.length !== 1 ? "s" : ""} exibida${logs.length !== 1 ? "s" : ""} (página ${page}/${pages})`}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-slate-50 text-xs text-slate-500 uppercase tracking-wide">
                  <th className="px-4 py-3 text-left">Data/Hora</th>
                  <th className="px-4 py-3 text-left">Ação</th>
                  <th className="px-4 py-3 text-left">Usuário</th>
                  <th className="px-4 py-3 text-left">Organização</th>
                  <th className="px-4 py-3 text-left">Entidade</th>
                  <th className="px-4 py-3 text-left">Descrição</th>
                  <th className="px-4 py-3 text-left">IP</th>
                </tr>
              </thead>
              <tbody>
                {logs.length === 0 && !loading && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      Nenhum registro encontrado.
                    </td>
                  </tr>
                )}
                {logs.map((log) => (
                  <tr key={log.id} className="border-b hover:bg-slate-50 transition-colors">
                    <td className="px-4 py-3 whitespace-nowrap text-slate-500 text-xs font-mono">
                      {fmt(log.createdAt)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={`inline-block px-2 py-0.5 rounded text-xs font-semibold ${ACTION_COLORS[log.action] || "bg-slate-100 text-slate-600"}`}>
                        {log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {log.user ? (
                        <div>
                          <p className="font-medium text-slate-800">{log.user.name || "—"}</p>
                          <p className="text-xs text-slate-400">{log.user.email}</p>
                        </div>
                      ) : (
                        <span className="text-slate-400 text-xs">sistema</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {log.organization ? (
                        <div>
                          <p className="font-medium text-slate-800">{log.organization.name}</p>
                          <p className="text-xs text-slate-400">{log.organization.slug}</p>
                        </div>
                      ) : (
                        <span className="text-slate-400 text-xs">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 font-mono">
                      {log.entityType}
                      <br />
                      <span className="text-slate-300">{log.entityId.slice(0, 12)}…</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 max-w-xs truncate">
                      {log.description || <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-400 font-mono whitespace-nowrap">
                      {log.ipAddress || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Paginação */}
      {pages > 1 && (
        <div className="flex items-center gap-2 justify-end">
          <Button
            variant="outline" size="sm"
            disabled={page <= 1 || loading}
            onClick={() => load(page - 1)}
          >
            Anterior
          </Button>
          <span className="text-sm text-slate-500">
            {page} / {pages}
          </span>
          <Button
            variant="outline" size="sm"
            disabled={page >= pages || loading}
            onClick={() => load(page + 1)}
          >
            Próxima
          </Button>
        </div>
      )}
    </div>
  );
}

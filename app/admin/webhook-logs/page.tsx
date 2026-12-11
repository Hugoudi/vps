"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";

type WebhookLog = {
  id: string;
  receivedAt: string;
  mpEventId: string;
  eventType: string;
  status: string;
  orgId: string | null;
  errorMessage: string | null;
};

type FullLog = WebhookLog & { payload: unknown };

const STATUS_COLORS: Record<string, string> = {
  processed: "bg-green-100 text-green-700 border-green-200",
  error:     "bg-red-100 text-red-700 border-red-200",
  ignored:   "bg-slate-100 text-slate-500 border-slate-200",
};

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins  = Math.floor(diff / 60000);
  if (mins < 1)  return "agora";
  if (mins < 60) return `${mins}min atrás`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24)  return `${hrs}h atrás`;
  return new Date(dateStr).toLocaleDateString("pt-BR");
}

export default function WebhookLogsPage() {
  const router = useRouter();
  const [logs, setLogs]       = useState<WebhookLog[]>([]);
  const [total, setTotal]     = useState(0);
  const [page, setPage]       = useState(1);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  const [filterStatus, setFilterStatus] = useState("");
  const [filterType,   setFilterType]   = useState("");
  const [filterOrg,    setFilterOrg]    = useState("");

  const [selected, setSelected] = useState<FullLog | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const limit = 50;

  const load = useCallback(async (p: number) => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(p), limit: String(limit) });
    if (filterStatus) params.set("status", filterStatus);
    if (filterType)   params.set("type",   filterType);
    if (filterOrg)    params.set("orgId",  filterOrg);

    const res = await fetch(`/api/admin/webhook-logs?${params}`);
    if (res.status === 403 || res.status === 401) { setForbidden(true); setLoading(false); return; }
    const data = await res.json();
    setLogs(data.logs ?? []);
    setTotal(data.total ?? 0);
    setLoading(false);
  }, [filterStatus, filterType, filterOrg]);

  useEffect(() => { setPage(1); load(1); }, [load]);

  async function openDetail(log: WebhookLog) {
    setLoadingDetail(true);
    setSelected(null);
    const res = await fetch("/api/admin/webhook-logs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: log.id }),
    });
    const data = await res.json();
    setSelected(data);
    setLoadingDetail(false);
  }

  if (forbidden) {
    return (
      <div className="flex items-center justify-center min-h-[40vh]">
        <div className="text-center">
          <p className="text-red-600 font-semibold mb-2">Acesso negado</p>
          <Button variant="outline" onClick={() => router.push("/admin")}>Voltar</Button>
        </div>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="max-w-7xl mx-auto py-8 px-4 space-y-6">
      <PageHeader
        title="Webhooks Mercado Pago"
        subtitle={`${total} evento${total !== 1 ? "s" : ""} registrado${total !== 1 ? "s" : ""}`}
      />

      {/* Filtros */}
      <Card>
        <CardContent className="pt-4 pb-4">
          <div className="flex flex-wrap gap-3 items-end">
            <div>
              <p className="text-xs text-slate-500 mb-1">Status</p>
              <select
                className="text-sm border rounded-md px-2 py-1.5 bg-white"
                value={filterStatus}
                onChange={e => setFilterStatus(e.target.value)}
              >
                <option value="">Todos</option>
                <option value="processed">Processado</option>
                <option value="error">Erro</option>
                <option value="ignored">Ignorado</option>
              </select>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Tipo de evento</p>
              <Input
                className="text-sm w-52"
                placeholder="ex: invoice.payment"
                value={filterType}
                onChange={e => setFilterType(e.target.value)}
              />
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Org ID</p>
              <Input
                className="text-sm w-56"
                placeholder="cuid da org"
                value={filterOrg}
                onChange={e => setFilterOrg(e.target.value)}
              />
            </div>
            <Button variant="outline" size="sm" onClick={() => { setPage(1); load(1); }}>
              Filtrar
            </Button>
            <Button variant="ghost" size="sm" onClick={() => { setFilterStatus(""); setFilterType(""); setFilterOrg(""); }}>
              Limpar
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Tabela */}
      <Card>
        <CardHeader className="py-3 px-5 border-b">
          <CardTitle className="text-sm font-semibold text-slate-700">
            Eventos recebidos
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="py-16 text-center text-sm text-slate-400">Carregando…</div>
          ) : logs.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-400">Nenhum evento encontrado.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b">
                    <th className="text-left px-4 py-2.5 font-semibold text-slate-500">Recebido</th>
                    <th className="text-left px-4 py-2.5 font-semibold text-slate-500">Tipo</th>
                    <th className="text-left px-4 py-2.5 font-semibold text-slate-500">Status</th>
                    <th className="text-left px-4 py-2.5 font-semibold text-slate-500">Org</th>
                    <th className="text-left px-4 py-2.5 font-semibold text-slate-500">MP Event ID</th>
                    <th className="text-left px-4 py-2.5 font-semibold text-slate-500">Erro</th>
                    <th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id} className="border-b hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">
                        {timeAgo(log.receivedAt)}
                        <span className="block text-slate-400">
                          {new Date(log.receivedAt).toLocaleTimeString("pt-BR")}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-700">{log.eventType}</td>
                      <td className="px-4 py-2.5">
                        <Badge className={cn("text-[10px] border", STATUS_COLORS[log.status] ?? "bg-slate-100")}>
                          {log.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-500 max-w-[140px] truncate">
                        {log.orgId ?? <span className="text-slate-300">—</span>}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-400 max-w-[200px] truncate">
                        {log.mpEventId}
                      </td>
                      <td className="px-4 py-2.5 text-red-600 max-w-[200px] truncate">
                        {log.errorMessage ?? <span className="text-slate-300">—</span>}
                      </td>
                      <td className="px-4 py-2.5">
                        <Button variant="ghost" size="sm" className="text-xs h-6 px-2" onClick={() => openDetail(log)}>
                          Ver payload
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Paginação */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t">
              <span className="text-xs text-slate-500">
                Página {page} de {totalPages} — {total} eventos
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline" size="sm"
                  disabled={page <= 1}
                  onClick={() => { const p = page - 1; setPage(p); load(p); }}
                >
                  Anterior
                </Button>
                <Button
                  variant="outline" size="sm"
                  disabled={page >= totalPages}
                  onClick={() => { const p = page + 1; setPage(p); load(p); }}
                >
                  Próxima
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal de payload */}
      {(selected || loadingDetail) && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => setSelected(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full max-h-[80vh] overflow-hidden flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b">
              <div>
                <p className="font-semibold text-slate-800 text-sm">{selected?.eventType ?? "Carregando…"}</p>
                <p className="text-xs text-slate-400 font-mono">{selected?.mpEventId}</p>
              </div>
              <button
                onClick={() => setSelected(null)}
                className="text-slate-400 hover:text-slate-600 text-lg leading-none"
              >
                ✕
              </button>
            </div>
            <div className="overflow-y-auto flex-1 p-5">
              {loadingDetail ? (
                <p className="text-sm text-slate-400 text-center py-8">Carregando payload…</p>
              ) : (
                <pre className="text-xs bg-slate-50 rounded-lg p-4 overflow-x-auto whitespace-pre-wrap break-all">
                  {JSON.stringify(selected?.payload, null, 2)}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

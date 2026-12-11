"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";

interface AuditLog {
  id: string;
  createdAt: string;
  user: {
    id: string;
    email: string;
    name: string;
  } | null;
  action: string;
  entityType: string;
  entityId: string;
  description: string | null;
  oldValues: any;
  newValues: any;
}

export default function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState({
    action: "",
    entityType: "",
  });

  useEffect(() => {
    loadLogs();
  }, []);

  async function loadLogs() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filter.action) params.append("action", filter.action);
      if (filter.entityType) params.append("entityType", filter.entityType);

      const response = await fetch(`/api/audit-logs?${params.toString()}`);
      const data = await response.json();
      setLogs(data.logs || []);
    } catch (error) {
      console.error("Erro ao carregar logs:", error);
    } finally {
      setLoading(false);
    }
  }

  const actionLabels: { [key: string]: string } = {
    BID_CREATED: "Licitação Criada",
    BID_UPDATED: "Licitação Atualizada",
    BID_DELETED: "Licitação Deletada",
    PROPOSAL_CREATED: "Proposta Criada",
    PROPOSAL_UPDATED: "Proposta Atualizada",
    PROPOSAL_DELETED: "Proposta Deletada",
    ATA_CREATED: "ATA Criada",
    ATA_UPDATED: "ATA Atualizada",
    ATA_DELETED: "ATA Deletada",
    COMMITMENT_CREATED: "Empenho Criado",
    COMMITMENT_UPDATED: "Empenho Atualizado",
    COMMITMENT_DELETED: "Empenho Deletado",
    USER_LOGIN: "Login",
    USER_LOGOUT: "Logout",
    USER_CREATED: "Usuário Criado",
    USER_UPDATED: "Usuário Atualizado",
    USER_DELETED: "Usuário Deletado",
    CONFIG_UPDATED: "Configuração Atualizada",
    IMPORT_STARTED: "Importação Iniciada",
    IMPORT_COMPLETED: "Importação Concluída",
    IMPORT_FAILED: "Importação Falhada",
    OTHER: "Outro",
  };

  const entityColors: { [key: string]: string } = {
    User: "bg-blue-50 text-blue-700",
    Bid: "bg-purple-50 text-purple-700",
    Proposal: "bg-green-50 text-green-700",
    Ata: "bg-yellow-50 text-yellow-700",
    Commitment: "bg-orange-50 text-orange-700",
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold mb-4">Logs de Auditoria</h1>
        <Card className="p-4">
          <div className="flex gap-4 flex-wrap">
            <div className="flex-1 min-w-[200px]">
              <label className="text-sm font-medium block mb-2">Ação</label>
              <Select 
                value={filter.action} 
                onChange={(e) => {
                  setFilter({ ...filter, action: e.target.value });
                  setTimeout(loadLogs, 0);
                }}
              >
                <option value="">Todas as ações</option>
                <option value="USER_LOGIN">Login</option>
                <option value="USER_CREATED">Usuário Criado</option>
                <option value="USER_UPDATED">Usuário Atualizado</option>
                <option value="USER_DELETED">Usuário Deletado</option>
                <option value="BID_CREATED">Licitação Criada</option>
                <option value="PROPOSAL_CREATED">Proposta Criada</option>
                <option value="PROPOSAL_UPDATED">Proposta Atualizada</option>
                <option value="PROPOSAL_DELETED">Proposta Deletada</option>
                <option value="ATA_CREATED">ATA Criada</option>
                <option value="COMMITMENT_CREATED">Empenho Criado</option>
              </Select>
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="text-sm font-medium block mb-2">Tipo de Entidade</label>
              <Select 
                value={filter.entityType}
                onChange={(e) => {
                  setFilter({ ...filter, entityType: e.target.value });
                  setTimeout(loadLogs, 0);
                }}
              >
                <option value="">Todos os tipos</option>
                <option value="User">Usuário</option>
                <option value="Bid">Licitação</option>
                <option value="Proposal">Proposta</option>
                <option value="Ata">ATA</option>
                <option value="Commitment">Empenho</option>
              </Select>
            </div>
          </div>
        </Card>
      </div>

      <div className="space-y-3">
        {logs.length === 0 ? (
          <Card className="p-8 text-center text-gray-500">
            Nenhum log encontrado
          </Card>
        ) : (
          logs.map((log) => (
            <Card key={log.id} className="p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-2">
                    <span
                      className={`text-xs font-semibold px-2 py-1 rounded ${
                        entityColors[log.entityType] || "bg-gray-100"
                      }`}
                    >
                      {log.entityType}
                    </span>
                    <span className="text-sm font-semibold">
                      {actionLabels[log.action] || log.action}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-gray-600 mb-2">
                    <span>
                      {log.user ? `${log.user.name} (${log.user.email})` : "Sistema"}
                    </span>
                    <span>•</span>
                    <span>ID: {log.entityId}</span>
                  </div>
                  {log.description && (
                    <p className="text-sm text-gray-700 mb-2">{log.description}</p>
                  )}
                  <div className="flex items-center gap-2 text-xs text-gray-500">
                    <span>
                      {new Date(log.createdAt).toLocaleString("pt-BR")}
                    </span>
                  </div>
                </div>
              </div>
              {(log.oldValues || log.newValues) && (
                <div className="mt-3 pt-3 border-t text-xs">
                  {log.oldValues && (
                    <div className="mb-2">
                      <strong className="text-red-600">Valores anteriores:</strong>
                      <pre className="bg-gray-100 p-2 rounded mt-1 overflow-auto">
                        {JSON.stringify(log.oldValues, null, 2)}
                      </pre>
                    </div>
                  )}
                  {log.newValues && (
                    <div>
                      <strong className="text-green-600">Valores novos:</strong>
                      <pre className="bg-gray-100 p-2 rounded mt-1 overflow-auto">
                        {JSON.stringify(log.newValues, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </Card>
          ))
        )}
      </div>
    </div>
  );
}

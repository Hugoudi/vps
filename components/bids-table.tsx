"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Trash2 } from "lucide-react";
import Link from "next/link";
import { formatDate } from "@/lib/utils";

interface Bid {
  id: string;
  createdAt: string;
  finalDate?: string | null;
  dataEncerramento?: string | null;
  orgao?: string;
  numeroProcesso?: string;
  numeroEdital?: string;
  ano?: number;
  modalidade?: string | null;
  title?: string;
  description?: string;
  objetivo?: string | null;
  companyName?: string | null;
  items?: any[];
  proposals?: any[];
  proposalStatuses?: string[];
}

export default function BidsTable({ bids: initialBids }: { bids: Bid[] }) {
  const [bids, setBids] = useState<Bid[]>(initialBids);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const compactText = (value?: string | null) => {
    if (!value) return "—";
    const cleaned = value.split("|")[0].split(" - ")[0].trim();
    if (!cleaned) return "—";
    return cleaned.length > 60 ? `${cleaned.slice(0, 57)}...` : cleaned;
  };

  const formatDateTime = (value?: string | null) => {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString("pt-BR");
  };

  const getStatus = (bid: Bid) => {
    const statuses = bid.proposalStatuses || [];
    const hasHomologado = statuses.includes("VENCIDA");
    if (hasHomologado) {
      return { label: "Homologado", variant: "info" as const };
    }

    const endDate = bid.finalDate ? new Date(bid.finalDate) : null;
    if (endDate && !Number.isNaN(endDate.getTime())) {
      if (new Date() < endDate) {
        return { label: "Em Aberto", variant: "success" as const };
      }
      return { label: "Em Andamento", variant: "warning" as const };
    }

    return { label: "Em Andamento", variant: "warning" as const };
  };

  const handleDelete = async () => {
    if (!selectedId) return;

    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/licitacoes/${selectedId}`, {
        method: "DELETE",
      });

      if (res.ok) {
        setBids(bids.filter((bid) => bid.id !== selectedId));
        setSelectedId(null);
      } else {
        const data = await res.json().catch(() => ({}));
        setDeleteError(data.error || `Erro ${res.status} ao deletar`);
      }
    } catch (err) {
      console.error("Erro ao deletar:", err);
      setDeleteError("Erro de conexão ao deletar");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <div className="border rounded-2xl overflow-x-auto">
        <Table className="text-[11px] min-w-[640px]" style={{ tableLayout: "fixed" }}>
          <THead>
            <TR>
              <TH className="text-left" style={{ width: "12%" }}>Empresa</TH>
              <TH className="text-left" style={{ width: "9%" }}>Processo</TH>
              <TH className="text-left" style={{ width: "8%" }}>Edital</TH>
              <TH className="text-center" style={{ width: "14%" }}>Modalidade</TH>
              <TH className="text-left" style={{ width: "10%" }}>Encerramento</TH>
              <TH className="text-center" style={{ width: "18%" }}>Descricao</TH>
              <TH className="text-center" style={{ width: "14%" }}>Orgao</TH>
              <TH className="text-center" style={{ width: "7%" }}>Status</TH>
              <TH className="text-left" style={{ width: "8%" }}>Acao</TH>
            </TR>
          </THead>
          <TBody>
            {bids.map((bid) => (
              <TR key={bid.id}>
                <TD className="text-slate-900 break-words whitespace-normal">
                  {bid.companyName || "—"}
                </TD>
                <TD className="text-slate-900 break-words whitespace-normal" title={bid.numeroProcesso || undefined}>
                  {bid.numeroProcesso ? bid.numeroProcesso.slice(0, 10) : "—"}
                </TD>
                <TD className="text-slate-600 break-words whitespace-normal" title={bid.numeroEdital || undefined}>
                  {bid.numeroEdital ? bid.numeroEdital.slice(0, 10) : "—"}
                </TD>
                <TD className="text-slate-600 text-center break-words whitespace-normal">
                  {bid.modalidade || "—"}
                </TD>
                <TD className="text-slate-600">
                  <div className="whitespace-nowrap">{bid.dataEncerramento || "—"}</div>
                </TD>
                <TD className="text-slate-600 text-center break-words whitespace-normal">
                  {compactText(bid.objetivo || bid.description || bid.title)}
                </TD>
                <TD className="text-slate-600 text-center break-words whitespace-normal">
                  {compactText(bid.orgao)}
                </TD>
                <TD className="text-center">
                  <Badge
                    variant={getStatus(bid).variant}
                    className="text-[10px]"
                  >
                    {getStatus(bid).label}
                  </Badge>
                </TD>
                <TD>
                  <div className="flex items-center gap-2">
                    <Link href={`/bids/${bid.id}`} className="text-blue-600 hover:underline">
                      Abrir
                    </Link>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setSelectedId(bid.id)}
                      className="text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="w-4 h-4 shrink-0" />
                    </Button>
                  </div>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </div>

      <Dialog open={!!selectedId} onOpenChange={(open) => { if (!open) { setSelectedId(null); setDeleteError(null); } }}>
        <DialogContent>
          <DialogTitle>Deletar Licitação</DialogTitle>
          <DialogDescription>
            Tem certeza que deseja deletar esta licitação? Esta ação não pode ser desfeita.
          </DialogDescription>
          {deleteError && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
              {deleteError}
            </div>
          )}
          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={() => setSelectedId(null)}>
              Cancelar
            </Button>
            <Button
              onClick={handleDelete}
              disabled={deleting}
              className="bg-red-600 hover:bg-red-700"
            >
              {deleting ? "Deletando..." : "Deletar"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

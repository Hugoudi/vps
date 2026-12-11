"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Eye, Trash2, AlertTriangle, ExternalLink } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";

interface AtaItem {
  id: string;
  quantidadeContratada: number;
  quantidadeEmpenhada: number;
  valorUnitario: number;
  bidItem: {
    description: string;
    unit: string;
  };
}

interface Ata {
  id: string;
  numero?: string;
  status: string;
  createdAt: string;
  dataInicio: string;
  dataFim: string;
  dataRegistro?: string;
  secretaria?: string;
  departamento?: string;
  observacao?: string;
  source?: "manual" | "pncp";
  tipoContrato?: "ATA" | "CONTRATO";
  valorGlobal?: number;
  totalItens?: number;
  urlContrato?: string | null;
  numeroControlePNCP?: string;
  proposal?: {
    id: string;
    _count?: {
      items: number;
    };
    bid: {
      orgao: string;
      numeroProcesso?: string;
      numeroEdital?: string;
      title?: string;
      company?: {
        name?: string;
      };
      licitacao?: {
        importJob?: {
          company?: {
            name?: string;
          };
        };
      };
    };
  } | null;
  commitments?: Array<{ id: string }>;
  items: AtaItem[];
}

interface AtaSemSubstituta {
  id: string;
  numero: string | null;
  dataFim: string;
  diasRestantes: number;
  orgao: string | null;
  valorTotal: number;
  topItems: string[];
}

export default function AtasPage() {
  const [atas, setAtas] = useState<Ata[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [semSubstituta, setSemSubstituta] = useState<AtaSemSubstituta[]>([]);

  useEffect(() => {
    loadAtas();
    fetch("/api/atas/expiring-no-substitute")
      .then((r) => r.ok ? r.json() : { atas: [] })
      .then((d) => setSemSubstituta(d.atas ?? []))
      .catch(() => {});
  }, []);

  const loadAtas = async () => {
    try {
      const res = await fetch("/api/atas");
      if (res.ok) {
        const data = await res.json();
        setAtas(data.atas || []);
      }
    } catch (error) {
      console.error("Erro ao carregar ATAs:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (ataId: string) => {
    if (!confirm("Tem certeza que deseja excluir esta ATA?")) {
      return;
    }

    try {
      const res = await fetch(`/api/atas/${ataId}`, {
        method: "DELETE",
      });

      if (res.ok) {
        alert("ATA excluída com sucesso!");
        loadAtas();
      } else {
        alert("Erro ao excluir ATA");
      }
    } catch (error) {
      console.error("Erro ao excluir ATA:", error);
      alert("Erro ao excluir ATA");
    }
  };

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
    }).format(value);

  const getDaysRemaining = (dataFim: string): number => {
    const hoje = new Date();
    const fim = new Date(dataFim);
    const diffTime = fim.getTime() - hoje.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays;
  };

  const getAlertColor = (days: number) => {
    if (days >= 365) return "bg-blue-100 text-blue-800 border-blue-300";
    if (days >= 245) return "bg-green-100 text-green-800 border-green-300";
    if (days >= 125) return "bg-yellow-100 text-yellow-800 border-yellow-300";
    return "bg-red-100 text-red-800 border-red-300";
  };

  const isAtaConcluida = (ata: Ata) =>
    ata.items.length > 0 &&
    ata.items.every(
      (item) => item.quantidadeEmpenhada >= item.quantidadeContratada
    );

  const normalize = (value?: string | null) =>
    (value || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();

  const ataMatchesSearch = (ata: Ata) => {
    const companyName =
      ata.proposal?.bid.company?.name ||
      ata.proposal?.bid.licitacao?.importJob?.company?.name ||
      "";

    const haystack = [
      companyName,
      ata.numero,
      ata.secretaria,
      ata.departamento,
      ata.proposal?.bid.orgao,
      ata.proposal?.bid.numeroProcesso,
      ata.proposal?.bid.numeroEdital,
      ata.status,
    ]
      .map((value) => normalize(value || ""))
      .join(" ");

    const term = normalize(searchTerm);
    if (!term) return true;
    return haystack.includes(term);
  };

  const atasAbertas = atas.filter((ata) => !isAtaConcluida(ata));
  const atasConcluidas = atas.filter((ata) => isAtaConcluida(ata));
  const atasAbertasFiltradas = atasAbertas.filter(ataMatchesSearch);
  const atasConcluidasFiltradas = atasConcluidas.filter(ataMatchesSearch);

  if (loading) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="animate-pulse space-y-3">
            <div className="h-4 w-48 rounded bg-slate-200" />
            <div className="h-3 w-80 rounded bg-slate-200" />
            <div className="h-3 w-64 rounded bg-slate-200" />
          </div>
        </CardContent>
      </Card>
    );
  }

  const renderAtasTable = (list: Ata[]) => (
    <div className="border rounded-2xl overflow-x-auto">
      <Table className="text-[11px]">
        <THead>
          <TR>
            <TH className="text-left">Empresa</TH>
            <TH className="text-left">Nº ATA</TH>
            <TH className="text-left">Secretaria / Depto</TH>
            <TH className="text-left">Órgão</TH>
            <TH className="text-left">Processo</TH>
            <TH className="text-left">Status</TH>
            <TH className="text-left">Alerta</TH>
            <TH className="text-left">Data Registro</TH>
            <TH className="text-left">Data Inicio</TH>
            <TH className="text-left">Data Fim</TH>
            <TH className="text-center">Itens</TH>
            <TH className="text-left">Valor Total</TH>
            <TH className="text-left">Em Aberto</TH>
            <TH className="text-left">Ações</TH>
          </TR>
        </THead>
        <TBody>
          {list.map((ata) => {
            const isConcluida = isAtaConcluida(ata);
            const statusLabel = isConcluida ? "CONCLUIDO" : ata.status;
            const statusVariant = isConcluida
              ? "success"
              : ata.status === "ATIVA"
              ? "success"
              : "secondary";
            const hasProposal = Boolean(ata.proposal);
            const hasCommitments = (ata.commitments?.length || 0) > 0;
            const isMigrated = (ata.observacao || "").includes("MIGRADA");
            const proposalItemsCount = ata.proposal?._count?.items ?? 0;
            const hasAllItems = proposalItemsCount > 0 && ata.items.length >= proposalItemsCount;
            const highlightMissing = isMigrated || (!hasProposal && !hasCommitments);

            return (
            <TR
              key={ata.id}
              className={highlightMissing ? "bg-red-50 text-red-900" : ""}
            >
              <TD className="text-slate-600">
                {ata.proposal?.bid.company?.name || ata.proposal?.bid.licitacao?.importJob?.company?.name || "—"}
              </TD>
              <TD className="font-medium text-blue-600">
                <div className="flex items-center gap-2">
                  {ata.numero || "—"}
                  {ata.source === "pncp" && (
                    <Badge variant="info" className="text-[9px]">
                      {ata.tipoContrato === "CONTRATO" ? "Contrato PNCP" : "PNCP"}
                    </Badge>
                  )}
                </div>
              </TD>
              <TD className="text-slate-600">
                {ata.secretaria || ata.departamento || "—"}
              </TD>
              <TD className="font-medium">
                {ata.proposal?.bid.orgao || "—"}
              </TD>
              <TD className="text-slate-600">
                {ata.proposal?.bid.numeroProcesso || "—"}
              </TD>
              <TD>
                <Badge variant={statusVariant} className="text-[10px]">
                  {statusLabel}
                </Badge>
              </TD>
              <TD className="whitespace-nowrap">
                {isConcluida ? (
                  <span className="text-slate-500">—</span>
                ) : (
                  (() => {
                    const days = getDaysRemaining(ata.dataFim);
                    return (
                      <div
                        className={`inline-block px-3 py-1 rounded border text-[10px] font-medium ${getAlertColor(days)}`}
                      >
                        {days} dias
                      </div>
                    );
                  })()
                )}
              </TD>
              <TD className="text-slate-600 whitespace-nowrap">
                {ata.dataRegistro
                  ? new Date(ata.dataRegistro).toLocaleDateString("pt-BR")
                  : "—"}
              </TD>
              <TD className="text-slate-600 whitespace-nowrap">
                {new Date(ata.dataInicio).toLocaleDateString("pt-BR")}
              </TD>
              <TD className="text-slate-600 whitespace-nowrap">
                {new Date(ata.dataFim).toLocaleDateString("pt-BR")}
              </TD>
              <TD className="text-center">
                <Badge variant="info">{ata.items.length}</Badge>
              </TD>
              <TD className="text-slate-600 whitespace-nowrap">
                {formatCurrency(
                  ata.source === "pncp" && ata.valorGlobal
                    ? ata.valorGlobal
                    : ata.items.reduce(
                        (sum, item) => sum + item.quantidadeContratada * item.valorUnitario,
                        0
                      )
                )}
              </TD>
              <TD className="text-slate-600 whitespace-nowrap">
                {ata.source === "pncp"
                  ? formatCurrency(0)
                  : formatCurrency(
                      ata.items.reduce(
                        (sum, item) =>
                          sum +
                          (item.quantidadeContratada - item.quantidadeEmpenhada) * item.valorUnitario,
                        0
                      )
                    )}
              </TD>
              <TD className="flex gap-2">
                {ata.source === "pncp" ? (
                  <>
                    {ata.items.length > 0 && (
                      <Button
                        asChild
                        size="sm"
                        variant="outline"
                        className="gap-1"
                      >
                        <Link href={`/atas/${ata.id}`}>
                          <Eye className="h-3 w-3" />
                          Ver
                        </Link>
                      </Button>
                    )}
                    <Button
                      asChild
                      size="sm"
                      variant="ghost"
                      className="gap-1"
                    >
                      <a href={ata.urlContrato || "#"} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-3 w-3" />
                        PNCP
                      </a>
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      asChild
                      size="sm"
                      variant="outline"
                      className="gap-1"
                    >
                      <Link href={`/atas/${ata.id}`}>
                        <Eye className="h-3 w-3" />
                        Ver
                      </Link>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleDelete(ata.id)}
                      className="text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </>
                )}
              </TD>
            </TR>
          );
          })}
        </TBody>
      </Table>
    </div>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="ATAs"
        subtitle="Gestão de Atas de Registro de Preços"
        breadcrumbs={[{ label: "Início", href: "/" }, { label: "ATAs" }]}
      />

      {/* Banner: ATAs expirando sem pregão substituto detectado */}
      {semSubstituta.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4">
          <div className="flex items-center gap-2 mb-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
            <p className="text-sm font-semibold text-amber-800">
              {semSubstituta.length} ATA{semSubstituta.length > 1 ? 's' : ''} expirando sem pregão substituto detectado
            </p>
          </div>
          <p className="text-xs text-amber-700 mb-3">
            Nenhum edital recente foi encontrado no PNCP para os órgãos abaixo. Verifique se há
            risco de interrupção de fornecimento.
          </p>
          <div className="flex flex-wrap gap-2">
            {semSubstituta.map((a) => (
              <a
                key={a.id}
                href={`/atas/${a.id}`}
                className="inline-flex flex-col items-start rounded border border-amber-200 bg-white px-3 py-2 text-[11px] hover:bg-amber-50 transition-colors"
              >
                <span className="font-semibold text-amber-900">{a.orgao ?? 'Sem órgão'}</span>
                <span className="text-amber-700">
                  {a.diasRestantes}d restantes
                  {a.numero ? ` · ATA ${a.numero}` : ''}
                </span>
                {a.topItems.length > 0 && (
                  <span className="text-gray-500 truncate max-w-[180px]">{a.topItems[0]}</span>
                )}
              </a>
            ))}
          </div>
        </div>
      )}
      <div className="max-w-md">
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por empresa, número ATA, órgão, processo, secretaria..."
          />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Lista de ATAs</CardTitle>
        </CardHeader>
        <CardContent>
          {atasAbertasFiltradas.length === 0 ? (
            <div className="text-center py-12 text-slate-600">
              <p className="mb-4">Nenhuma ATA em aberto para o filtro informado.</p>
              {atasAbertas.length === 0 && (
                <p className="text-sm">Crie uma proposta e selecione os itens para gerar uma ATA.</p>
              )}
            </div>
          ) : (
            renderAtasTable(atasAbertasFiltradas)
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Lista de ATAs Concluídas</CardTitle>
        </CardHeader>
        <CardContent>
          {atasConcluidasFiltradas.length === 0 ? (
            <div className="text-center py-12 text-slate-600">
              <p className="mb-4">Nenhuma ATA concluída para o filtro informado.</p>
            </div>
          ) : (
            renderAtasTable(atasConcluidasFiltradas)
          )}
        </CardContent>
      </Card>
    </div>
  );
}

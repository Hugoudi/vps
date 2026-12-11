"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Trash2, FileText, TrendingUp } from "lucide-react";

interface PriceSuggestion {
  count: number;
  min: number | null;
  max: number | null;
  avg: number | null;
  p25: number | null;
  p75: number | null;
}

interface ProposalItem {
  id: string;
  loteItem?: string | null;
  codigoItem?: string | null;
  descricaoItem?: string | null;
  quantidadeItem?: number | null;
  valorOrcado?: number | null;
  valorUnitario?: number | null;
  marca?: string | null;
  modelo?: string | null;
  vlrUnitMinimo?: number | null;
  valorIntervaloMinimo?: number | null;
  valorCotacao?: number | null;
  link?: string | null;
  bidItem?: {
    quantity?: number | null;
  } | null;
}

type EditableItemFields = {
  loteItem?: string;
  codigoItem?: string;
  descricaoItem?: string;
  quantidadeItem?: string;
  valorOrcado?: string;
  valorUnitario?: string;
  marca?: string;
  modelo?: string;
  valorCotacao?: string;
  vlrUnitMinimo?: string;
  link?: string;
};

interface Proposal {
  id: string;
  status: string;
  createdAt: string;
  bid: {
    id: string;
    licitacaoId: string;
    orgao: string;
    numeroProcesso?: string;
    title?: string;
    openDate?: string | null;
    company?: {
      name?: string | null;
    } | null;
  };
  items: ProposalItem[];
  atas?: Array<{
    id: string;
    numero: string | null;
    status: string;
  }>;
}

type Company = {
  id: string;
  name: string;
};

export default function ProposalDetailPage() {
  const params = useParams();
  const router = useRouter();
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());
  const [creatingAta, setCreatingAta] = useState(false);
  const [showAtaForm, setShowAtaForm] = useState(false);
  const [ataNumero, setAtaNumero] = useState<string>("");
  const [ataData, setAtaData] = useState<string>("");
  const [editedItems, setEditedItems] = useState<Map<string, EditableItemFields>>(new Map());
  const [saving, setSaving] = useState(false);
  const [editingOrgao, setEditingOrgao] = useState(false);
  const [orgaoValue, setOrgaoValue] = useState("");
  const [savingOrgao, setSavingOrgao] = useState(false);
  const [editingCompany, setEditingCompany] = useState(false);
  const [companyValue, setCompanyValue] = useState("");
  const [savingCompany, setSavingCompany] = useState(false);
  const [loadingCompanies, setLoadingCompanies] = useState(false);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [priceSuggestions, setPriceSuggestions] = useState<Map<string, PriceSuggestion | null>>(new Map());

  useEffect(() => {
    loadProposal();
  }, [params.id]);

  const fetchPriceSuggestion = async (itemId: string, descricao: string | null | undefined) => {
    if (!descricao || descricao.trim().length < 3) return;
    if (priceSuggestions.has(itemId)) return; // já buscou
    setPriceSuggestions((prev) => new Map(prev).set(itemId, null)); // mark loading
    try {
      const res = await fetch(`/api/market-price/suggest?q=${encodeURIComponent(descricao.trim())}`);
      if (res.ok) {
        const data = await res.json();
        setPriceSuggestions((prev) => new Map(prev).set(itemId, data.count > 0 ? data : null));
      }
    } catch {
      // silencioso
    }
  };

  const loadProposal = async () => {
    try {
      const res = await fetch(`/api/proposals/${params.id}`);
      if (res.ok) {
        const data = await res.json();
        setProposal(data.proposal);
        setOrgaoValue(data.proposal?.bid?.orgao || "");
        setCompanyValue(data.proposal?.bid?.company?.name || "");
      }
    } catch (error) {
      console.error("Erro ao carregar proposta", error);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteProposal = async () => {
    if (!confirm("Tem certeza que deseja excluir esta proposta?")) {
      return;
    }

    try {
      const res = await fetch(`/api/proposals/${params.id}`, {
        method: "DELETE",
      });

      if (res.ok) {
        alert("Proposta excluída com sucesso!");
        router.push("/proposals");
      } else {
        alert("Erro ao excluir proposta");
      }
    } catch (error) {
      console.error("Erro ao excluir proposta:", error);
      alert("Erro ao excluir proposta");
    }
  };

  const handleSaveOrgao = async () => {
    if (!proposal?.bid?.licitacaoId) return;
    setSavingOrgao(true);
    try {
      const res = await fetch(`/api/bids/${proposal.bid.licitacaoId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgao: orgaoValue.trim() || null }),
      });

      if (!res.ok) {
        alert("Erro ao atualizar órgão");
        return;
      }

      setProposal((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          bid: {
            ...prev.bid,
            orgao: orgaoValue.trim() || "",
          },
        };
      });
      setEditingOrgao(false);
    } catch (error) {
      console.error("Erro ao atualizar órgão:", error);
      alert("Erro ao atualizar órgão");
    } finally {
      setSavingOrgao(false);
    }
  };

  const handleSaveCompany = async () => {
    if (!proposal?.bid?.licitacaoId) return;
    setSavingCompany(true);
    try {
      const res = await fetch(`/api/bids/${proposal.bid.licitacaoId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyName: companyValue.trim() || null }),
      });

      if (!res.ok) {
        alert("Erro ao atualizar empresa");
        return;
      }

      setProposal((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          bid: {
            ...prev.bid,
            company: {
              name: companyValue.trim() || null,
            },
          },
        };
      });
      setEditingCompany(false);
    } catch (error) {
      console.error("Erro ao atualizar empresa:", error);
      alert("Erro ao atualizar empresa");
    } finally {
      setSavingCompany(false);
    }
  };

  const loadCompanies = async () => {
    if (companies.length > 0) return;
    setLoadingCompanies(true);
    try {
      const res = await fetch("/api/companies");
      const data = await res.json();
      setCompanies(Array.isArray(data?.companies) ? data.companies : []);
    } catch (error) {
      console.error("Erro ao carregar empresas:", error);
      alert("Erro ao carregar empresas cadastradas");
    } finally {
      setLoadingCompanies(false);
    }
  };

  const handleStartEditCompany = async () => {
    await loadCompanies();
    setEditingCompany(true);
  };

  const handleGenerateAta = async () => {
    if (selectedItemIds.size === 0) {
      alert("Selecione pelo menos um item para gerar ATA");
      return;
    }

    if (!ataNumero.trim()) {
      alert("Informe o número da ATA");
      return;
    }

    if (!ataData.trim()) {
      alert("Informe a data da ATA");
      return;
    }

    // Validar campos obrigatórios nos itens selecionados
    if (proposal) {
      const incompletos: string[] = [];
      for (const itemId of Array.from(selectedItemIds)) {
        const item = proposal.items.find(i => i.id === itemId);
        if (!item) continue;
        const marca = editedItems.get(itemId)?.marca ?? item.marca ?? '';
        const modelo = editedItems.get(itemId)?.modelo ?? item.modelo ?? '';
        const quantidade = editedItems.get(itemId)?.quantidadeItem ?? (item.quantidadeItem ?? item.bidItem?.quantity ?? 0);
        const valor = editedItems.get(itemId)?.valorUnitario ?? item.valorUnitario ?? item.valorCotacao ?? 0;
        if (!marca.trim() || !modelo.trim() || Number(quantidade) <= 0 || Number(valor) <= 0) {
          incompletos.push(item.codigoItem || item.descricaoItem?.slice(0, 30) || itemId);
        }
      }
      if (incompletos.length > 0) {
        alert(`Preencha Quantidade, Marca, Modelo e Valor Unit. nos itens:\n${incompletos.join('\n')}`);
        return;
      }
    }

    setCreatingAta(true);
    try {
      const res = await fetch(`/api/proposals/${params.id}/generate-ata`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemIds: Array.from(selectedItemIds),
          numero: ataNumero,
          data: ataData,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        alert("ATA gerada com sucesso!");
        setShowAtaForm(false);
        setAtaNumero("");
        setAtaData("");
        setSelectedItemIds(new Set());
        // Redirecionar para a ATA criada
        if (data.ata?.id) {
          router.push(`/atas/${data.ata.id}`);
        } else {
          loadProposal();
        }
      } else {
        const error = await res.json();
        alert(`Erro ao gerar ATA: ${error.error || "Erro desconhecido"}`);
      }
    } catch (error) {
      console.error("Erro ao gerar ATA:", error);
      alert("Erro ao gerar ATA");
    } finally {
      setCreatingAta(false);
    }
  };

  const handleSaveChanges = async () => {
    if (editedItems.size === 0) {
      alert("Nenhuma alteração para salvar");
      return;
    }

    setSaving(true);
    try {
      const updates = Array.from(editedItems.entries()).map(([itemId, changes]) => ({
        itemId,
        ...changes,
      }));

      const res = await fetch(`/api/proposals/${params.id}/items`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: updates }),
      });

      if (res.ok) {
        alert("Alterações salvas com sucesso!");
        setEditedItems(new Map());
        loadProposal();
      } else {
        const error = await res.json();
        alert(`Erro ao salvar: ${error.error || "Erro desconhecido"}`);
      }
    } catch (error) {
      console.error("Erro ao salvar:", error);
      alert("Erro ao salvar alterações");
    } finally {
      setSaving(false);
    }
  };

  const handleFieldChange = (itemId: string, field: keyof EditableItemFields, value: string) => {
    setEditedItems((prev) => {
      const current = prev.get(itemId) || {};
      const updated = { ...current, [field]: value };
      const next = new Map(prev);
      next.set(itemId, updated);
      return next;
    });
  };

  const getFieldValue = (item: ProposalItem, field: keyof EditableItemFields): string => {
    const edited = editedItems.get(item.id);
    if (edited && field in edited) {
      return edited[field] || "";
    }

    if (field === "quantidadeItem") {
      const quantityValue = item.quantidadeItem ?? item.bidItem?.quantity;
      if (quantityValue === null || quantityValue === undefined) return "";
      return String(quantityValue);
    }

    const value = item[field as keyof ProposalItem];
    if (value === null || value === undefined) return "";
    return String(value);
  };

  const toggleItemSelection = (itemId: string) => {
    const newSelection = new Set(selectedItemIds);
    if (newSelection.has(itemId)) {
      newSelection.delete(itemId);
    } else {
      newSelection.add(itemId);
    }
    setSelectedItemIds(newSelection);
  };

  const formatNumberDisplay = (value: any): string => {
    if (value === null || value === undefined || value === "") return "";
    
    const num = typeof value === "number" ? value : parseFloat(String(value).replace(/\./g, "").replace(",", "."));
    if (isNaN(num)) return "";
    
    const fixed = num.toFixed(2);
    const parts = fixed.split(".");
    const intPart = parts[0];
    const decPart = parts[1];
    
    const intFormatted = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    
    return intFormatted + "," + decPart;
  };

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
  if (!proposal) {
    return (
      <Card>
        <CardContent className="p-6 text-center text-slate-600">
          Proposta nao encontrada.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">Proposta</h1>
          <div className="text-sm text-slate-600 flex flex-wrap items-center gap-2">
            <span className="font-medium">Empresa:</span>
            {editingCompany ? (
              <>
                <select
                  value={companyValue}
                  onChange={(e) => setCompanyValue(e.target.value)}
                  className="h-7 w-72 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-900"
                  disabled={savingCompany || loadingCompanies}
                >
                  <option value="">Sem empresa</option>
                  {companies.map((company) => (
                    <option key={company.id} value={company.name}>
                      {company.name}
                    </option>
                  ))}
                </select>
                <Button size="sm" onClick={handleSaveCompany} disabled={savingCompany}>
                  {savingCompany ? "Salvando..." : "Salvar"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setCompanyValue(proposal.bid.company?.name || "");
                    setEditingCompany(false);
                  }}
                >
                  Cancelar
                </Button>
              </>
            ) : (
              <>
                <span>{proposal.bid.company?.name || "—"}</span>
                <Button size="sm" variant="outline" onClick={handleStartEditCompany}>
                  Editar
                </Button>
              </>
            )}
            <span className="text-slate-400">|</span>
            <span className="font-medium">Órgão:</span>
            {editingOrgao ? (
              <>
                <Input
                  value={orgaoValue}
                  onChange={(e) => setOrgaoValue(e.target.value)}
                  className="h-7 w-72"
                  placeholder="Órgão"
                />
                <Button size="sm" onClick={handleSaveOrgao} disabled={savingOrgao}>
                  {savingOrgao ? "Salvando..." : "Salvar"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setOrgaoValue(proposal.bid.orgao || "");
                    setEditingOrgao(false);
                  }}
                >
                  Cancelar
                </Button>
              </>
            ) : (
              <>
                <span>{proposal.bid.orgao || "—"}</span>
                <Button size="sm" variant="outline" onClick={() => setEditingOrgao(true)}>
                  Editar
                </Button>
              </>
            )}
            <span className="text-slate-400">|</span>
            <span>Processo: {proposal.bid.numeroProcesso || "—"}</span>
            <span className="text-slate-400">|</span>
            <span>Prazo: {proposal.bid.openDate ? new Date(proposal.bid.openDate).toLocaleDateString("pt-BR") : "—"}</span>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          {editedItems.size > 0 && (
            <Button 
              onClick={handleSaveChanges}
              disabled={saving}
              className="bg-green-600 hover:bg-green-700 gap-2"
            >
              {saving ? "Salvando..." : `✓ Salvar (${editedItems.size})`}
            </Button>
          )}
          <Link href={`/bids/${proposal.bid.licitacaoId}`}>
            <Button type="button" variant="outline" size="sm">
              Ver Licitação
            </Button>
          </Link>
          {proposal.atas && proposal.atas.length > 0 && (
            <Link href={`/atas/${proposal.atas[0].id}`}>
              <Button type="button" variant="outline" size="sm">
                Ver ATA
              </Button>
            </Link>
          )}
          <Badge variant={proposal.status === "EM_PREPARACAO" ? "secondary" : "info"}>
            {proposal.status}
          </Badge>
          <Button 
            onClick={() => {
              if (selectedItemIds.size === 0) {
                alert("Marque o checkbox de pelo menos um item na tabela para gerar ATA");
                return;
              }
              setShowAtaForm(true);
            }}
            disabled={creatingAta}
            variant="default"
            className="gap-2"
          >
            <FileText className="h-4 w-4" />
            {selectedItemIds.size > 0 ? `Gerar ATAs (${selectedItemIds.size})` : "Gerar ATAs"}
          </Button>
          <Button 
            onClick={handleDeleteProposal}
            variant="destructive"
          >
            <Trash2 className="h-4 w-4 mr-2" />
            Excluir
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-baseline gap-3">
            Itens da Proposta
            <span className="text-xs font-normal text-slate-500">Marque o checkbox da coluna ATA para selecionar itens e gerar uma ATA</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {proposal.items.length === 0 ? (
            <div className="text-center py-10 text-slate-600">
              Nenhum item registrado para esta proposta.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="text-[11px]">
                <THead>
                  <TR>
                    <TH className="text-center" style={{ width: '40px', minWidth: '40px' }} title="Marque para incluir na ATA">☑ ATA</TH>
                    <TH className="text-left" style={{ width: '60px', minWidth: '60px' }}>Lote</TH>
                    <TH className="text-left" style={{ width: '60px', minWidth: '60px' }}>Item</TH>
                    <TH className="text-left">Descricao</TH>
                    <TH className="text-center" style={{ width: '64px', minWidth: '64px' }}>Qtd</TH>
                    <TH className="text-right" style={{ width: '96px', minWidth: '96px' }}>V. Orcado</TH>
                    <TH className="text-right" style={{ width: '96px', minWidth: '96px' }}>V. Unitario</TH>
                    <TH className="text-left" style={{ width: '110px', minWidth: '110px' }}>Marca</TH>
                    <TH className="text-left" style={{ width: '110px', minWidth: '110px' }}>Modelo</TH>
                    <TH className="text-right" style={{ width: '96px', minWidth: '96px' }}>V. Venda</TH>
                    <TH className="text-right" style={{ width: '96px', minWidth: '96px' }}>Custo</TH>
                    <TH className="text-left" style={{ width: '130px', minWidth: '130px' }}>Link</TH>
                  </TR>
                </THead>
                <TBody>
                  {proposal.items.map((item) => (
                    <TR key={item.id}>
                      <TD className="text-center">
                        <input
                          type="checkbox"
                          checked={selectedItemIds.has(item.id)}
                          onChange={() => toggleItemSelection(item.id)}
                          className="h-4 w-4 rounded border border-slate-300 cursor-pointer"
                        />
                      </TD>
                      <TD style={{ width: '60px', minWidth: '60px' }}>
                        <input
                          type="text"
                          value={getFieldValue(item, "loteItem")}
                          onChange={(e) => handleFieldChange(item.id, "loteItem", e.target.value)}
                          className="w-full px-2 py-1 border border-slate-200 rounded text-[11px] focus:outline-none focus:ring-1 focus:ring-blue-400"
                          placeholder="Lote"
                        />
                      </TD>
                      <TD className="whitespace-nowrap" style={{ width: '60px', minWidth: '60px' }}>
                        <span>{item.codigoItem || "—"}</span>
                      </TD>
                      <TD>
                        <span>{item.descricaoItem || "—"}</span>
                      </TD>
                      <TD className="text-center" style={{ width: '72px', minWidth: '72px' }}>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={getFieldValue(item, "quantidadeItem")}
                          onChange={(e) => handleFieldChange(item.id, "quantidadeItem", e.target.value)}
                          className="w-full min-w-[56px] px-2 py-1 border border-slate-200 rounded text-[11px] text-center focus:outline-none focus:ring-1 focus:ring-blue-400"
                          placeholder="Qtd"
                        />
                      </TD>
                      <TD className="text-right" style={{ width: '96px', minWidth: '96px' }}>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={getFieldValue(item, "valorOrcado")}
                          onChange={(e) => handleFieldChange(item.id, "valorOrcado", e.target.value)}
                          className="w-full px-2 py-1 border border-slate-200 rounded text-[11px] text-right focus:outline-none focus:ring-1 focus:ring-blue-400"
                          placeholder="0,00"
                        />
                      </TD>
                      <TD className="text-right" style={{ width: '96px', minWidth: '96px' }}>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={getFieldValue(item, "valorUnitario")}
                          onChange={(e) => handleFieldChange(item.id, "valorUnitario", e.target.value)}
                          onFocus={() => fetchPriceSuggestion(item.id, item.descricaoItem)}
                          className="w-full px-2 py-1 border border-slate-200 rounded text-[11px] text-right focus:outline-none focus:ring-1 focus:ring-blue-400"
                          placeholder="0,00"
                        />
                        {priceSuggestions.get(item.id) && (() => {
                          const s = priceSuggestions.get(item.id)!;
                          const fmtR = (v: number | null) => v != null ? `R$\u00a0${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : null;
                          return (
                            <div className="mt-0.5 text-[9px] text-teal-700 flex items-center gap-0.5 justify-end" title={`${s.count} registros: mín ${fmtR(s.min)} · máx ${fmtR(s.max)}`}>
                              <TrendingUp className="w-2.5 h-2.5 flex-shrink-0" />
                              {fmtR(s.avg) || fmtR(s.p25) || fmtR(s.min)}
                            </div>
                          );
                        })()}
                      </TD>
                      <TD style={{ width: '110px', minWidth: '110px' }}>
                        <input
                          type="text"
                          value={getFieldValue(item, "marca")}
                          onChange={(e) => handleFieldChange(item.id, "marca", e.target.value)}
                          className="w-full px-2 py-1 border border-slate-200 rounded text-[11px] focus:outline-none focus:ring-1 focus:ring-blue-400"
                          placeholder="Marca"
                        />
                      </TD>
                      <TD style={{ width: '110px', minWidth: '110px' }}>
                        <input
                          type="text"
                          value={getFieldValue(item, "modelo")}
                          onChange={(e) => handleFieldChange(item.id, "modelo", e.target.value)}
                          className="w-full px-2 py-1 border border-slate-200 rounded text-[11px] focus:outline-none focus:ring-1 focus:ring-blue-400"
                          placeholder="Modelo"
                        />
                      </TD>
                      <TD className="text-right font-semibold" style={{ width: '96px', minWidth: '96px' }}>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={getFieldValue(item, "valorCotacao")}
                          onChange={(e) => handleFieldChange(item.id, "valorCotacao", e.target.value)}
                          className="w-full px-2 py-1 border border-slate-200 rounded text-[11px] text-right focus:outline-none focus:ring-1 focus:ring-blue-400"
                          placeholder="0,00"
                        />
                      </TD>
                      <TD className="text-right" style={{ width: '96px', minWidth: '96px' }}>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={getFieldValue(item, "vlrUnitMinimo")}
                          onChange={(e) => handleFieldChange(item.id, "vlrUnitMinimo", e.target.value)}
                          className="w-full px-2 py-1 border border-slate-200 rounded text-[11px] text-right focus:outline-none focus:ring-1 focus:ring-blue-400"
                          placeholder="0,00"
                        />
                      </TD>
                      <TD style={{ width: '130px', minWidth: '130px' }}>
                        <input
                          type="text"
                          value={getFieldValue(item, "link")}
                          onChange={(e) => handleFieldChange(item.id, "link", e.target.value)}
                          className="w-full px-2 py-1 border border-slate-200 rounded text-[11px] focus:outline-none focus:ring-1 focus:ring-blue-400"
                          placeholder="Link"
                        />
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          )}

          <div className="flex justify-end mt-4 pt-2 border-t border-slate-200">
            <p className="text-sm font-semibold text-slate-700">
              Total: R$ {formatNumberDisplay(proposal.items.reduce((sum, item) => {
                const qty = item.quantidadeItem ?? item.bidItem?.quantity ?? 0;
                const unitPrice = item.valorCotacao || item.valorUnitario || 0;
                return sum + qty * unitPrice;
              }, 0))}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Dialog para dados da ATA */}
      <Dialog open={showAtaForm} onOpenChange={setShowAtaForm}>
        <DialogContent className="sm:max-w-md">
          <DialogTitle className="text-black">Dados da ATA</DialogTitle>
          <DialogDescription className="text-black">
            Informe o número e a data da ATA para gerar o documento com {selectedItemIds.size} item(ns) selecionado(s).
          </DialogDescription>
          
          <div className="space-y-4 mt-4">
            <div>
              <label className="text-sm font-medium text-black block mb-2">
                Número da ATA <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                value={ataNumero}
                onChange={(e) => setAtaNumero(e.target.value)}
                placeholder="Ex: ATA/2026/001"
                className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm text-black focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="text-sm font-medium text-black block mb-2">
                Data da ATA <span className="text-red-600">*</span>
              </label>
              <input
                type="date"
                value={ataData}
                onChange={(e) => setAtaData(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm text-black focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div className="flex gap-2 justify-end mt-6">
            <Button
              variant="outline"
              onClick={() => setShowAtaForm(false)}
            >
              Cancelar
            </Button>
            <Button
              onClick={handleGenerateAta}
              disabled={creatingAta || !ataNumero.trim() || !ataData.trim()}
            >
              {creatingAta ? "Gerando..." : `Gerar ATA`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

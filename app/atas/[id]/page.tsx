'use client';

import { useEffect, useState, use } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Plus } from "lucide-react";
import { formatDate } from "@/lib/utils";

export default function AtaPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params);
  const router = useRouter();
  const [ata, setAta] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [secretaria, setSecretaria] = useState<string>('');
  const [isEditingSecretaria, setIsEditingSecretaria] = useState(false);
  const [savingSecretaria, setSavingSecretaria] = useState(false);
  const [departamento, setDepartamento] = useState<string>('');
  const [isEditingDepartamento, setIsEditingDepartamento] = useState(false);
  const [savingDepartamento, setSavingDepartamento] = useState(false);
  const [observacao, setObservacao] = useState<string>('');
  const [isEditingObservacao, setIsEditingObservacao] = useState(false);
  const [savingObservacao, setSavingObservacao] = useState(false);
  const [dataInicio, setDataInicio] = useState<string>('');
  const [dataFim, setDataFim] = useState<string>('');
  const [isEditingVigencia, setIsEditingVigencia] = useState(false);
  const [savingVigencia, setSavingVigencia] = useState(false);
  const [showEmpenhoDialog, setShowEmpenhoDialog] = useState(false);
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [itemQuantities, setItemQuantities] = useState<Map<string, number>>(new Map());
  const [numeroEmpenho, setNumeroEmpenho] = useState<string>('');
  const [dataEmpenho, setDataEmpenho] = useState<string>('');
  const [obsEmpenho, setObsEmpenho] = useState<string>('');
  const [creatingEmpenho, setCreatingEmpenho] = useState(false);
  const [editedItems, setEditedItems] = useState<Map<string, { marca?: string; modelo?: string }>>(new Map());
  const [savingItems, setSavingItems] = useState(false);

  useEffect(() => {
    const fetchAta = async () => {
      try {
        console.log("Fetching ATA with ID:", resolvedParams.id);
        const res = await fetch(`/api/atas/${resolvedParams.id}`);
        console.log("Response status:", res.status);
        if (!res.ok) {
          setError('ATA não encontrada');
          return;
        }
        const data = await res.json();
        console.log("ATA data:", data);
        setAta(data.ata);
        setSecretaria(data.ata.secretaria || '');
        setDepartamento(data.ata.departamento || '');
        setObservacao(data.ata.observacao || '');
        setDataInicio(data.ata.dataInicio ? new Date(data.ata.dataInicio).toISOString().split('T')[0] : '');
        setDataFim(data.ata.dataFim ? new Date(data.ata.dataFim).toISOString().split('T')[0] : '');
      } catch (err) {
        console.error("Erro ao buscar ATA:", err);
        setError('Erro ao buscar dados da ATA');
      } finally {
        setLoading(false);
      }
    };

    fetchAta();
  }, [resolvedParams.id]);


  const handleSaveSecretaria = async () => {
    setSavingSecretaria(true);
    try {
      const res = await fetch(`/api/atas/${resolvedParams.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ secretaria }),
      });

      if (res.ok) {
        const data = await res.json();
        setAta(data.ata);
        setIsEditingSecretaria(false);
      } else {
        alert('Erro ao salvar secretaria');
      }
    } catch (err) {
      console.error('Erro ao salvar secretaria:', err);
      alert('Erro ao salvar secretaria');
    } finally {
      setSavingSecretaria(false);
    }
  };

  const handleSaveObservacao = async () => {
    setSavingObservacao(true);
    try {
      const res = await fetch(`/api/atas/${resolvedParams.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ observacao }),
      });

      if (res.ok) {
        const data = await res.json();
        setAta(data.ata);
        setIsEditingObservacao(false);
      } else {
        alert('Erro ao salvar observação');
      }
    } catch (err) {
      console.error('Erro ao salvar observação:', err);
      alert('Erro ao salvar observação');
    } finally {
      setSavingObservacao(false);
    }
  };

  const handleSaveDepartamento = async () => {
    setSavingDepartamento(true);
    try {
      const res = await fetch(`/api/atas/${resolvedParams.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ departamento }),
      });

      if (res.ok) {
        const data = await res.json();
        setAta(data.ata);
        setIsEditingDepartamento(false);
      } else {
        alert('Erro ao salvar departamento');
      }
    } catch (err) {
      console.error('Erro ao salvar departamento:', err);
      alert('Erro ao salvar departamento');
    } finally {
      setSavingDepartamento(false);
    }
  };

  const handleSaveVigencia = async () => {
    if (!dataInicio || !dataFim) {
      alert('Preencha ambas as datas');
      return;
    }
    
    setSavingVigencia(true);
    try {
      const res = await fetch(`/api/atas/${resolvedParams.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ dataInicio, dataFim }),
      });

      if (res.ok) {
        const data = await res.json();
        setAta(data.ata);
        setIsEditingVigencia(false);
      } else {
        alert('Erro ao salvar vigência');
      }
    } catch (err) {
      console.error('Erro ao salvar vigência:', err);
      alert('Erro ao salvar vigência');
    } finally {
      setSavingVigencia(false);
    }
  };

  const toggleItemSelection = (itemId: string, maxQuantity: number) => {
    const newSelection = new Set(selectedItems);
    if (newSelection.has(itemId)) {
      newSelection.delete(itemId);
      const newQuantities = new Map(itemQuantities);
      newQuantities.delete(itemId);
      setItemQuantities(newQuantities);
    } else {
      newSelection.add(itemId);
      const newQuantities = new Map(itemQuantities);
      newQuantities.set(itemId, 1);
      setItemQuantities(newQuantities);
    }
    setSelectedItems(newSelection);
  };

  const updateItemQuantity = (itemId: string, quantity: number) => {
    const newQuantities = new Map(itemQuantities);
    const newSelection = new Set(selectedItems);

    if (quantity > 0) {
      newQuantities.set(itemId, quantity);
      newSelection.add(itemId);
    } else {
      newQuantities.delete(itemId);
      newSelection.delete(itemId);
    }

    setItemQuantities(newQuantities);
    setSelectedItems(newSelection);
  };
  const handleItemFieldChange = (itemId: string, field: 'marca' | 'modelo', value: string) => {
    const current = editedItems.get(itemId) || {};
    const updated = { ...current, [field]: value };
    setEditedItems(new Map(editedItems).set(itemId, updated));
  };

  const getItemFieldValue = (item: any, field: 'marca' | 'modelo') => {
    const edited = editedItems.get(item.id);
    if (edited && field in edited) {
      return edited[field];
    }
    return item[field];
  };

  const handleSaveItems = async () => {
    if (editedItems.size === 0) {
      alert('Nenhuma alteração para salvar');
      return;
    }

    setSavingItems(true);
    try {
      const updates = Array.from(editedItems.entries()).map(([itemId, changes]) => ({
        itemId,
        ...changes
      }));

      const res = await fetch(`/api/atas/${resolvedParams.id}/items`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: updates })
      });

      if (res.ok) {
        alert('Alterações salvas com sucesso!');
        setEditedItems(new Map());
        // Recarregar ATA
        const ataRes = await fetch(`/api/atas/${resolvedParams.id}`);
        if (ataRes.ok) {
          const ataData = await ataRes.json();
          setAta(ataData.ata);
        }
      } else {
        const error = await res.json();
        alert(`Erro: ${error.error || 'Erro desconhecido'}`);
      }
    } catch (err) {
      console.error('Erro ao salvar itens:', err);
      alert('Erro ao salvar alterações');
    } finally {
      setSavingItems(false);
    }
  };
  const handleGerarEmpenho = async () => {
    if (selectedItems.size === 0) {
      alert('Selecione pelo menos um item');
      return;
    }

    // Validar campos obrigatórios nos itens selecionados
    if (ata?.items) {
      const incompletos: string[] = [];
      for (const itemId of Array.from(selectedItems)) {
        const ataItem = ata.items.find((i: any) => i.id === itemId);
        if (!ataItem) continue;
        const marca = editedItems.get(itemId)?.marca ?? ataItem.marca ?? '';
        const modelo = editedItems.get(itemId)?.modelo ?? ataItem.modelo ?? '';
        const qtd = itemQuantities.get(itemId) ?? 0;
        const valor = ataItem.valorUnitario ?? 0;
        if (!marca.trim() || !modelo.trim() || qtd <= 0 || valor <= 0) {
          incompletos.push(ataItem.bidItem?.description?.slice(0, 30) || itemId);
        }
      }
      if (incompletos.length > 0) {
        alert(`Preencha Quantidade, Marca, Modelo e Valor Unit. nos itens:\n${incompletos.join('\n')}`);
        return;
      }
    }

    const items = Array.from(selectedItems).map(itemId => ({
      ataItemId: itemId,
      quantity: itemQuantities.get(itemId) || 1
    }));

    setCreatingEmpenho(true);
    try {
      const res = await fetch('/api/empenhos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ataId: resolvedParams.id,
          numero: numeroEmpenho,
          data: dataEmpenho,
          obs: obsEmpenho,
          items
        })
      });

      if (res.ok) {
        const data = await res.json();
        alert('Empenho criado com sucesso!');
        setShowEmpenhoDialog(false);
        setSelectedItems(new Set());
        setItemQuantities(new Map());
        setNumeroEmpenho('');
        setDataEmpenho('');
        setObsEmpenho('');
        // Recarregar ATA
        const ataRes = await fetch(`/api/atas/${resolvedParams.id}`);
        if (ataRes.ok) {
          const ataData = await ataRes.json();
          setAta(ataData.ata);
        }
      } else {
        const error = await res.json();
        alert(`Erro: ${error.error || 'Erro desconhecido'}`);
      }
    } catch (err) {
      console.error('Erro ao criar empenho:', err);
      alert('Erro ao criar empenho');
    } finally {
      setCreatingEmpenho(false);
    }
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

  if (error || !ata) {
    return (
      <Card>
        <CardContent className="p-6 text-center">
          <p className="text-slate-600">{error || 'ATA nao encontrada.'}</p>
          <Link href="/atas" className="text-sm text-blue-600 hover:underline">
            Voltar para ATAs
          </Link>
        </CardContent>
      </Card>
    );
  }

  const qtdEmAberto = ata.resumo?.qtdEmAberto;
  const qtdContratada = ata.resumo?.qtdContratada;
  const isConcluida =
    typeof qtdEmAberto === "number" &&
    typeof qtdContratada === "number" &&
    qtdContratada > 0 &&
    qtdEmAberto <= 0;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <h1 className="text-xl font-bold text-slate-900">ATA {ata.numero || `#${ata.id.substring(0, 12)}`}</h1>
              <Badge
                variant={
                  isConcluida
                    ? "success"
                    : ata.status === "VENCIDA"
                    ? "destructive"
                    : "default"
                }
              >
                {isConcluida ? "CONCLUIDO" : ata.status}
              </Badge>
              {ata.proposal?.id ? (
                <Link href={`/proposals/${ata.proposal.id}`}>
                  <Button type="button" variant="outline" size="sm">
                    Ver Proposta
                  </Button>
                </Link>
              ) : null}
              <Button
                size="sm"
                onClick={() => {
                  // Preencher com dados da ATA
                  setNumeroEmpenho(ata.numero || '');
                  setDataEmpenho(new Date().toISOString().split('T')[0]);
                  setShowEmpenhoDialog(true);
                }}
                className="gap-2"
              >
                <Plus className="h-4 w-4" />
                Gerar Empenho
              </Button>
            </div>
            {!isConcluida && ata.alerts?.length > 0 && (
              <div className="flex gap-2">
                {ata.alerts.map((a: any) => (
                  <Badge key={a.id} variant={a.type === "VENCIDA" ? "destructive" : "secondary"} className="text-xs">
                    {a.type === "VENCIDA" ? "Vencida" : `Vence em ${a.daysRemaining}d`}
                  </Badge>
                ))}
              </div>
            )}
          </div>
          
          <div className="space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <div>
                <span className="text-slate-500">Empresa:</span>
                <span className="ml-1 font-semibold text-slate-900">
                  {ata.proposal?.bid?.company?.name || ata.proposal?.bid?.licitacao?.importJob?.company?.name || "—"}
                </span>
              </div>
              
              <div>
                <span className="text-slate-500">Órgão:</span>
                <span className="ml-1 font-medium text-slate-900">
                  {ata.proposal?.bid?.orgao || "—"}
                </span>
              </div>
              
              <div>
                <span className="text-slate-500">Processo:</span>
                <span className="ml-1 font-medium text-slate-900">
                  {ata.proposal?.bid?.numeroProcesso || "—"}
                </span>
              </div>
            </div>
            
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <div className="flex items-center gap-1">
                <span className="text-slate-500">Vigência:</span>
              {isEditingVigencia ? (
                <>
                  <input
                    type="date"
                    value={dataInicio}
                    onChange={(e) => setDataInicio(e.target.value)}
                    className="px-2 py-0.5 border border-slate-300 rounded text-xs text-black focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  <span className="text-slate-500">até</span>
                  <input
                    type="date"
                    value={dataFim}
                    onChange={(e) => setDataFim(e.target.value)}
                    className="px-2 py-0.5 border border-slate-300 rounded text-xs text-black focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  <Button
                    size="sm"
                    onClick={handleSaveVigencia}
                    disabled={savingVigencia}
                    className="h-5 w-5 p-0"
                  >
                    ✓
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setDataInicio(ata.dataInicio ? new Date(ata.dataInicio).toISOString().split('T')[0] : '');
                      setDataFim(ata.dataFim ? new Date(ata.dataFim).toISOString().split('T')[0] : '');
                      setIsEditingVigencia(false);
                    }}
                    className="h-5 w-5 p-0"
                  >
                    ✕
                  </Button>
                </>
              ) : (
                <>
                  <span className="font-medium text-slate-900">
                    {formatDate(ata.dataInicio)} - {formatDate(ata.dataFim)}
                  </span>
                  <button
                    onClick={() => setIsEditingVigencia(true)}
                    className="text-blue-600 hover:text-blue-800 text-xs underline ml-1"
                  >
                    editar
                  </button>
                </>
              )}
            </div>
            
              <div className="flex items-center gap-1">
                <span className="text-slate-500">Secretaria:</span>
              {isEditingSecretaria ? (
                <>
                  <input
                    type="text"
                    value={secretaria}
                    onChange={(e) => setSecretaria(e.target.value)}
                    placeholder="Digite a secretaria"
                    className="flex-1 px-2 py-0.5 border border-slate-300 rounded text-xs text-black focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  <Button
                    size="sm"
                    onClick={handleSaveSecretaria}
                    disabled={savingSecretaria}
                    className="h-5 w-5 p-0"
                  >
                    ✓
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSecretaria(ata.secretaria || '');
                      setIsEditingSecretaria(false);
                    }}
                    className="h-5 w-5 p-0"
                  >
                    ✕
                  </Button>
                </>
              ) : (
                <>
                  <span className="font-medium text-slate-900">{secretaria || '—'}</span>
                  <button
                    onClick={() => setIsEditingSecretaria(true)}
                    className="text-blue-600 hover:text-blue-800 text-xs underline ml-1"
                  >
                    editar
                  </button>
                </>
              )}
            </div>
            
              <div className="flex items-center gap-1">
                <span className="text-slate-500">Departamento:</span>
              {isEditingDepartamento ? (
                <>
                  <input
                    type="text"
                    value={departamento}
                    onChange={(e) => setDepartamento(e.target.value.slice(0, 50))}
                    placeholder="Máx 50 caracteres"
                    maxLength={50}
                    className="flex-1 px-2 py-0.5 border border-slate-300 rounded text-xs text-black focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  <Button
                    size="sm"
                    onClick={handleSaveDepartamento}
                    disabled={savingDepartamento}
                    className="h-5 w-5 p-0"
                  >
                    ✓
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setDepartamento(ata.departamento || '');
                      setIsEditingDepartamento(false);
                    }}
                    className="h-5 w-5 p-0"
                  >
                    ✕
                  </Button>
                </>
              ) : (
                <>
                  <span className="font-medium text-slate-900">{departamento || '—'}</span>
                  <button
                    onClick={() => setIsEditingDepartamento(true)}
                    className="text-blue-600 hover:text-blue-800 text-xs underline ml-1"
                  >
                    editar
                  </button>
                </>
              )}
            </div>
            
              <div className="flex items-center gap-1">
                <span className="text-slate-500">Observação:</span>
              {isEditingObservacao ? (
                <>
                  <input
                    type="text"
                    value={observacao}
                    onChange={(e) => setObservacao(e.target.value.slice(0, 50))}
                    placeholder="Máx 50 caracteres"
                    maxLength={50}
                    className="flex-1 px-2 py-0.5 border border-slate-300 rounded text-xs text-black focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  <Button
                    size="sm"
                    onClick={handleSaveObservacao}
                    disabled={savingObservacao}
                    className="h-5 w-5 p-0"
                  >
                    ✓
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setObservacao(ata.observacao || '');
                      setIsEditingObservacao(false);
                    }}
                    className="h-5 w-5 p-0"
                  >
                    ✕
                  </Button>
                </>
              ) : (
                <>
                  <span className="font-medium text-slate-900">{observacao || '—'}</span>
                  <button
                    onClick={() => setIsEditingObservacao(true)}
                    className="text-blue-600 hover:text-blue-800 text-xs underline ml-1"
                  >
                    editar
                  </button>
                </>
              )}
            </div>
            </div>
          </div>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Resumo Financeiro e de Estoque</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="border-l-4 border-blue-500 pl-4 py-2">
              <p className="text-sm text-slate-600 mb-1">Valor Total Contratado</p>
              <p className="font-bold text-xl text-slate-900">
                R$ {(ata.resumo?.valorTotalContratado || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2})}
              </p>
            </div>
            <div className="border-l-4 border-green-500 pl-4 py-2">
              <p className="text-sm text-slate-600 mb-1">Valor Empenhado</p>
              <p className="font-bold text-xl text-green-700">
                R$ {(ata.resumo?.valorEmpenhado || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2})}
              </p>
            </div>
            <div className="border-l-4 border-orange-500 pl-4 py-2">
              <p className="text-sm text-slate-600 mb-1">Valor Em Aberto</p>
              <p className="font-bold text-xl text-orange-600">
                R$ {(ata.resumo?.valorEmAberto || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2})}
              </p>
            </div>
            <div className="border-l-4 border-purple-500 pl-4 py-2">
              <p className="text-sm text-slate-600 mb-1">Quantidade Contratada</p>
              <p className="font-bold text-xl text-slate-900">
                {(ata.resumo?.qtdContratada || 0).toLocaleString('pt-BR')}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-lg">Itens / Controle de Estoque</CardTitle>
            {editedItems.size > 0 && (
              <Button
                onClick={handleSaveItems}
                disabled={savingItems}
                className="bg-green-600 hover:bg-green-700"
              >
                {savingItems ? 'Salvando...' : `✓ Salvar (${editedItems.size})`}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {ata.items?.length ? (
            <div className="overflow-x-auto">
              <Table>
                <THead>
                  <TR>
                    <TH className="text-left">Item</TH>
                    <TH className="text-left">Marca</TH>
                    <TH className="text-left">Modelo</TH>
                    <TH className="text-right">Valor Unit.</TH>
                    <TH className="text-center">Contratada</TH>
                    <TH className="text-center">Empenhada</TH>
                    <TH className="text-center">Em Aberto</TH>
                    <TH className="text-center">Entregue</TH>
                    <TH className="text-left w-[140px]">Link</TH>
                  </TR>
                </THead>
                <TBody>
                  {ata.items.map((item: any) => {
                    const saldoEmpenhar = item.quantidadeContratada - item.quantidadeEmpenhada;
                    return (
                      <TR key={item.id}>
                        <TD className="text-xs max-w-md">
                          <span className="line-clamp-2" title={item.bidItem.description}>
                            {item.bidItem.description}
                          </span>
                        </TD>
                        <TD className="text-xs whitespace-nowrap">
                          <input
                            type="text"
                            value={getItemFieldValue(item, 'marca') || ''}
                            onChange={(e) => handleItemFieldChange(item.id, 'marca', e.target.value)}
                            placeholder="Marca"
                            className="w-full px-2 py-1 border border-slate-200 rounded text-xs text-black focus:outline-none focus:ring-1 focus:ring-blue-400"
                          />
                        </TD>
                        <TD className="text-xs whitespace-nowrap">
                          <input
                            type="text"
                            value={getItemFieldValue(item, 'modelo') || ''}
                            onChange={(e) => handleItemFieldChange(item.id, 'modelo', e.target.value)}
                            placeholder="Modelo"
                            className="w-full px-2 py-1 border border-slate-200 rounded text-xs text-black focus:outline-none focus:ring-1 focus:ring-blue-400"
                          />
                        </TD>
                        <TD className="text-right whitespace-nowrap">
                          R$ {item.valorUnitario.toLocaleString('pt-BR', {minimumFractionDigits: 2})}
                        </TD>
                        <TD className="text-center">{item.quantidadeContratada}</TD>
                        <TD className="text-center">{item.quantidadeEmpenhada}</TD>
                        <TD className={`text-center font-semibold ${saldoEmpenhar > 0 ? "text-orange-600" : "text-green-600"}`}>
                          {saldoEmpenhar}
                        </TD>
                        <TD className="text-center">{item.quantidadeEntregue}</TD>
                        <TD className="text-xs w-[140px] max-w-[140px]">
                          {item.link ? (
                            <a
                              href={item.link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block max-w-[120px] truncate text-blue-600 hover:underline"
                              title={item.link}
                            >
                              {item.link}
                            </a>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </div>
          ) : (
            <div className="text-center py-10 text-slate-600">
              Nenhum item registrado para esta ATA.
            </div>
          )}
        </CardContent>
      </Card>

      {/* Seção de Empenhos */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Empenhos Gerados</CardTitle>
        </CardHeader>
        <CardContent>
          {ata.commitments && ata.commitments.length > 0 ? (
            <div className="space-y-2">
              {ata.commitments.map((commitment: any) => (
                <div key={commitment.id} className="flex items-center justify-between p-3 border rounded-lg hover:bg-slate-50">
                  <div className="flex-1">
                    <div className="flex items-center gap-3">
                      <span className="font-semibold text-slate-900">
                        Empenho {commitment.numero || `#${commitment.id.substring(0, 8)}`}
                      </span>
                      <Badge variant={commitment.status === "concluido" ? "success" : "default"}>
                        {commitment.status || "pendente"}
                      </Badge>
                    </div>
                    {commitment.data && (
                      <p className="text-xs text-slate-600 mt-1">
                        Data: {new Date(commitment.data).toLocaleDateString('pt-BR')}
                      </p>
                    )}
                    {commitment.obs && (
                      <p className="text-xs text-slate-600">Obs: {commitment.obs}</p>
                    )}
                    <p className="text-xs text-slate-500 mt-1">
                      {commitment.items?.length || 0} {commitment.items?.length === 1 ? 'item' : 'itens'}
                    </p>
                  </div>
                  <Link href={`/empenhos/${commitment.id}`}>
                    <Button type="button" variant="outline" size="sm">
                      Ver Detalhes
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-8 text-slate-600">
              Nenhum empenho gerado para esta ATA.
            </div>
          )}
        </CardContent>
      </Card>

      {/* Dialog para gerar empenho */}
      <Dialog open={showEmpenhoDialog} onOpenChange={setShowEmpenhoDialog}>
        <DialogContent className="max-w-4xl max-h-[80vh] overflow-y-auto text-black">
          <DialogTitle className="text-black">Gerar Empenho</DialogTitle>
          <DialogDescription className="text-black">
            Selecione os itens e quantidades para o empenho
          </DialogDescription>

          <div className="space-y-4 mt-4">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-sm font-medium text-black block mb-2">Número do Empenho</label>
                <input
                  type="text"
                  value={numeroEmpenho}
                  onChange={(e) => setNumeroEmpenho(e.target.value)}
                  placeholder="Ex: 2026NE000001"
                  className="w-full px-3 py-2 border border-slate-300 rounded text-sm text-black focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-black block mb-2">Data</label>
                <input
                  type="date"
                  value={dataEmpenho}
                  onChange={(e) => setDataEmpenho(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded text-sm text-black focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-black block mb-2">Observação</label>
                <input
                  type="text"
                  value={obsEmpenho}
                  onChange={(e) => setObsEmpenho(e.target.value)}
                  placeholder="Observação"
                  className="w-full px-3 py-2 border border-slate-300 rounded text-sm text-black focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="border rounded">
              <table className="w-full text-xs text-black">
                <thead className="bg-slate-100 border-b">
                  <tr className="text-black">
                    <th className="p-2 text-center w-12 text-black">Sel.</th>
                    <th className="p-2 text-left text-black">Item</th>
                    <th className="p-2 text-center text-black">Marca</th>
                    <th className="p-2 text-center text-black">Modelo</th>
                    <th className="p-2 text-center text-black">Em Aberto</th>
                    <th className="p-2 text-center w-32 text-black">Quantidade</th>
                  </tr>
                </thead>
                <tbody>
                  {ata.items?.map((item: any) => {
                    const saldoEmpenhar = item.quantidadeContratada - item.quantidadeEmpenhada;
                    const isSelected = selectedItems.has(item.id);
                    return (
                      <tr key={item.id} className="border-b hover:bg-slate-50 text-black">
                        <td className="p-2 text-center text-black">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleItemSelection(item.id, saldoEmpenhar)}
                            disabled={saldoEmpenhar <= 0}
                            className="h-4 w-4 rounded border border-slate-300 cursor-pointer"
                          />
                        </td>
                        <td className="p-2">
                          <div className="line-clamp-2 text-black">{item.bidItem.description}</div>
                        </td>
                        <td className="p-2 text-center text-black">{item.marca || "—"}</td>
                        <td className="p-2 text-center text-black">{item.modelo || "—"}</td>
                        <td className="p-2 text-center font-semibold">
                          {saldoEmpenhar > 0 ? (
                            <span className="text-orange-600">{saldoEmpenhar}</span>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </td>
                        <td className="p-2 text-center text-black">
                          <input
                            type="number"
                            min="1"
                            max={saldoEmpenhar}
                            disabled={saldoEmpenhar <= 0}
                            value={itemQuantities.get(item.id) ?? ''}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const qty = raw === '' ? 0 : Math.min(Number(raw), saldoEmpenhar);
                              updateItemQuantity(item.id, qty);
                            }}
                            className="w-20 px-2 py-1 border border-slate-300 rounded text-center text-black focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-50"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex gap-2 justify-end mt-6">
            <Button
              variant="outline"
              onClick={() => setShowEmpenhoDialog(false)}
            >
              Cancelar
            </Button>
            <Button
              onClick={handleGerarEmpenho}
              disabled={creatingEmpenho || selectedItems.size === 0}
            >
              {creatingEmpenho ? 'Gerando...' : `Gerar Empenho (${selectedItems.size} item${selectedItems.size !== 1 ? 'ns' : ''})`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

    </div>
  );
}

'use client';

import { useEffect, useState, use } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { formatDate } from "@/lib/utils";

export default function GerarEmpenhoPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params);
  const router = useRouter();
  const [ata, setAta] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [numeroEmpenho, setNumeroEmpenho] = useState('');
  const [dataEmpenho, setDataEmpenho] = useState(
    new Date().toISOString().split('T')[0]
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [numeroProcesso, setNumeroProcesso] = useState('');
  const [numeroAta, setNumeroAta] = useState('');
  const [dataAta, setDataAta] = useState('');
  const [savingAtaInfo, setSavingAtaInfo] = useState(false);

  useEffect(() => {
    const fetchAta = async () => {
      try {
        const res = await fetch(`/api/atas/${resolvedParams.id}`);
        if (!res.ok) {
          setError('ATA não encontrada');
          return;
        }
        const data = await res.json();
        setAta(data.ata);
        const processoValue = data.ata?.proposal?.bid?.numeroProcesso || '';
        const processoLimpo =
          typeof processoValue === 'string' && processoValue.toLowerCase().includes('não informado')
            ? ''
            : processoValue;
        setNumeroProcesso(processoLimpo);
        setNumeroAta(data.ata?.numero || '');
        setDataAta(
          data.ata?.dataRegistro
            ? new Date(data.ata.dataRegistro).toISOString().split('T')[0]
            : ''
        );
        // Pré-selecionar todos os itens com saldo a empenhar
        const itemsWithBalance = data.ata.items
          ?.filter((item: any) => item.quantidadeContratada - item.quantidadeEmpenhada > 0)
          .map((item: any) => item.id) || [];
        setSelectedItems(itemsWithBalance);
        
        // Inicializar quantidades com o saldo disponível
        const initialQuantities: Record<string, number> = {};
        data.ata.items?.forEach((item: any) => {
          const saldo = item.quantidadeContratada - item.quantidadeEmpenhada;
          if (saldo > 0) {
            initialQuantities[item.id] = saldo;
          }
        });
        setQuantities(initialQuantities);
      } catch (err) {
        console.error("Erro ao buscar ATA:", err);
        setError('Erro ao buscar dados da ATA');
      } finally {
        setLoading(false);
      }
    };

    fetchAta();
  }, [resolvedParams.id]);

  const handleToggleItem = (itemId: string) => {
    setSelectedItems((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]
    );
  };

  const handleQuantityChange = (itemId: string, value: string) => {
    const numValue = parseInt(value, 10);
    const item = availableItems.find((i: any) => i.id === itemId);
    if (!item) return;

    const maxQuantity = item.quantidadeContratada - item.quantidadeEmpenhada;
    
    if (isNaN(numValue) || numValue < 1) {
      setQuantities((prev) => ({ ...prev, [itemId]: 1 }));
    } else if (numValue > maxQuantity) {
      setQuantities((prev) => ({ ...prev, [itemId]: maxQuantity }));
    } else {
      setQuantities((prev) => ({ ...prev, [itemId]: numValue }));
    }
  };

  const handleSelectAll = () => {
    if (selectedItems.length === availableItems.length) {
      setSelectedItems([]);
    } else {
      setSelectedItems(availableItems.map((item: any) => item.id));
    }
  };

  const handleGenerateCommitment = async () => {
    if (selectedItems.length === 0) {
      alert('Selecione pelo menos um item');
      return;
    }

    if (!numeroEmpenho.trim()) {
      alert('Informe o número do empenho');
      return;
    }

    // Validar campos obrigatórios nos itens selecionados
    if (ata?.items) {
      const incompletos: string[] = [];
      for (const itemId of selectedItems) {
        const ataItem = ata.items.find((i: any) => i.id === itemId);
        if (!ataItem) continue;
        const marca = ataItem.marca ?? '';
        const modelo = ataItem.modelo ?? '';
        const qtd = quantities[itemId] ?? 0;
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

    setIsSubmitting(true);
    try {
      const items = selectedItems.map((itemId) => ({
        itemId,
        quantity: quantities[itemId] || 1,
      }));

      const res = await fetch(`/api/atas/${resolvedParams.id}/commitments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ 
          items,
          numeroEmpenho,
          dataEmpenho,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Erro ao gerar empenho');
      }

      const data = await res.json();
      alert(`Empenho ${data.commitment.numero} gerado com sucesso!`);
      router.push(`/atas/${resolvedParams.id}`);
    } catch (err) {
      console.error('Erro ao gerar empenho:', err);
      alert(err instanceof Error ? err.message : 'Erro ao gerar empenho');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveAtaInfo = async () => {
    if (!numeroProcesso.trim() && !numeroAta.trim() && !dataAta.trim()) {
      alert('Informe ao menos um dos dados da ATA');
      return;
    }

    setSavingAtaInfo(true);
    try {
      const res = await fetch(`/api/atas/${resolvedParams.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          numeroProcesso,
          numeroAta,
          dataAta,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Erro ao salvar dados da ATA');
      }

      setAta((prev: any) => {
        if (!prev) return prev;
        return {
          ...prev,
          numero: numeroAta.trim() || prev.numero,
          dataRegistro: dataAta ? new Date(dataAta).toISOString() : prev.dataRegistro,
          proposal: {
            ...prev.proposal,
            bid: {
              ...prev.proposal?.bid,
              numeroProcesso: numeroProcesso.trim() || prev.proposal?.bid?.numeroProcesso,
            },
          },
        };
      });

      alert('Dados da ATA atualizados com sucesso!');
    } catch (err) {
      console.error('Erro ao salvar dados da ATA:', err);
      alert(err instanceof Error ? err.message : 'Erro ao salvar dados da ATA');
    } finally {
      setSavingAtaInfo(false);
    }
  };


  if (loading) {
    return (
      <Card>
        <CardContent className="py-10">
          <p className="text-center text-slate-600">Carregando...</p>
        </CardContent>
      </Card>
    );
  }

  if (error || !ata) {
    return (
      <Card>
        <CardContent className="py-10">
          <p className="text-center text-red-600">{error || 'ATA não encontrada'}</p>
        </CardContent>
      </Card>
    );
  }

  const availableItems = ata.items?.filter(
    (item: any) => item.quantidadeContratada - item.quantidadeEmpenhada > 0
  ) || [];

  const totalToCommit = availableItems
    .filter((item: any) => selectedItems.includes(item.id))
    .reduce((sum: number, item: any) => {
      const quantidade = quantities[item.id] || 0;
      return sum + item.valorUnitario * quantidade;
    }, 0);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link href={`/atas/${resolvedParams.id}`}>
          <Button variant="outline" size="sm">
            ← Voltar
          </Button>
        </Link>
        <h1 className="text-3xl font-bold text-slate-900">Gerar Empenho</h1>
      </div>

      <Card>
        <CardHeader>
          <p className="text-sm text-slate-600 font-semibold mt-2">
            {ata.proposal?.bid?.licitacao?.importJob?.company?.name}
          </p>
          <p className="text-sm text-slate-600 mt-1">
            Órgão: {ata.proposal?.bid?.orgao}
          </p>
          <p className="text-sm text-slate-600">
            Processo: {numeroProcesso} | Edital: {ata.proposal?.bid?.numeroEdital || "—"} | ATA: {numeroAta} | Data: {dataAta ? formatDate(dataAta) : ''}
          </p>
        </CardHeader>
        <CardContent className="text-sm">
          {(!numeroProcesso || !numeroAta || !dataAta) && (
            <div className="mt-2 grid grid-cols-1 md:grid-cols-4 gap-2 items-end">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Número do Processo</label>
                <input
                  type="text"
                  value={numeroProcesso}
                  onChange={(e) => setNumeroProcesso(e.target.value)}
                  placeholder="Informe o número do processo"
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Número da ATA</label>
                <input
                  type="text"
                  value={numeroAta}
                  onChange={(e) => setNumeroAta(e.target.value)}
                  placeholder="Informe o número da ATA"
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Data da ATA</label>
                <input
                  type="date"
                  value={dataAta}
                  onChange={(e) => setDataAta(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                />
              </div>
              <div>
                <Button
                  onClick={handleSaveAtaInfo}
                  disabled={savingAtaInfo}
                  className="w-full"
                >
                  {savingAtaInfo ? 'Salvando...' : 'Salvar dados'}
                </Button>
              </div>
            </div>
          )}
          <p>Vigência: {formatDate(ata.dataInicio)} - {formatDate(ata.dataFim)}</p>
        </CardContent>
      </Card>

      {availableItems.length === 0 ? (
        <Card>
          <CardContent className="py-10">
            <p className="text-center text-slate-600">
              Todos os itens já foram inteiramente empenhados
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Dados do Empenho</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-2">
                    Número do Empenho *
                  </label>
                  <input
                    type="text"
                    value={numeroEmpenho}
                    onChange={(e) => setNumeroEmpenho(e.target.value)}
                    placeholder="Ex: 2026NE000123"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-2">
                    Data do Empenho *
                  </label>
                  <input
                    type="date"
                    value={dataEmpenho}
                    onChange={(e) => setDataEmpenho(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                    required
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex items-center justify-between">
              <CardTitle>Itens Disponíveis para Empenho</CardTitle>
              <Badge variant="secondary">{availableItems.length} itens</Badge>
            </CardHeader>
            <CardContent>
              <Table>
                <THead>
                  <TR>
                    <TH style={{ width: '40px' }}>
                      <Checkbox
                        checked={selectedItems.length === availableItems.length}
                        onChange={handleSelectAll}
                      />
                    </TH>
                    <TH>Item</TH>
                    <TH>Valor Unit.</TH>
                    <TH>Contratada</TH>
                    <TH>Empenhada</TH>
                    <TH>Disponível</TH>
                    <TH>Qtd a Empenhar</TH>
                    <TH>Total</TH>
                  </TR>
                </THead>
                <TBody>
                  {availableItems.map((item: any) => {
                    const quantidadeDisponivel = item.quantidadeContratada - item.quantidadeEmpenhada;
                    const quantidadeAEmpenhar = quantities[item.id] || quantidadeDisponivel;
                    const totalItem = item.valorUnitario * quantidadeAEmpenhar;
                    const isSelected = selectedItems.includes(item.id);

                    return (
                      <TR key={item.id}>
                        <TD>
                          <Checkbox
                            checked={isSelected}
                            onChange={() => handleToggleItem(item.id)}
                          />
                        </TD>
                        <TD className="text-xs">{item.bidItem.description.substring(0, 50)}</TD>
                        <TD>R$ {item.valorUnitario.toFixed(2)}</TD>
                        <TD>{item.quantidadeContratada}</TD>
                        <TD>{item.quantidadeEmpenhada}</TD>
                        <TD className="font-bold text-slate-600">{quantidadeDisponivel}</TD>
                        <TD>
                          <input
                            type="number"
                            min="1"
                            max={quantidadeDisponivel}
                            value={quantidadeAEmpenhar}
                            onChange={(e) => handleQuantityChange(item.id, e.target.value)}
                            disabled={!isSelected}
                            className="w-20 px-2 py-1 border border-slate-300 rounded text-center focus:outline-none focus:ring-2 focus:ring-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                          />
                        </TD>
                        <TD className="font-bold">R$ {totalItem.toFixed(2)}</TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </CardContent>
          </Card>

          <Card className="bg-slate-50">
            <CardContent className="pt-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-slate-600 text-sm">Itens Selecionados: {selectedItems.length}</p>
                  <p className="text-2xl font-bold mt-2">
                    Total: R$ {totalToCommit.toFixed(2)}
                  </p>
                </div>
                <div className="flex gap-3">
                  <Link href={`/atas/${resolvedParams.id}`}>
                    <Button variant="outline">Cancelar</Button>
                  </Link>
                  <Button
                    variant="default"
                    onClick={handleGenerateCommitment}
                    disabled={selectedItems.length === 0 || isSubmitting}
                  >
                    {isSubmitting ? 'Gerando...' : 'Gerar Empenho'}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

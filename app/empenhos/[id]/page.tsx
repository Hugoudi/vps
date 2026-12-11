'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { formatDate } from '@/lib/utils';

interface CommitmentItem {
  id: string;
  quantity: number;
  valorTotal: number;
  valorUnitario: number;
  ataItem: {
    marca?: string | null;
    modelo?: string | null;
    bidItem: {
      description: string;
      unit: string;
    };
  };
}

interface BankAccount {
  id: string;
  banco: string;
  agencia: string;
  conta: string;
  titular: string;
  saldoAtual: number;
  ativo: boolean;
}

interface Commitment {
  id: string;
  numero: string;
  data: string;
  valorTotal: number;
  status: string;
  transporte?: string | null;
  dataColeta?: string | null;
  dataEntrega?: string | null;
  responsavelRecebimento?: string | null;
  obs?: string | null;
  items: CommitmentItem[];
  ata: {
    id: string;
    numero: string;
    secretaria?: string | null;
    departamento?: string | null;
    proposal?: {
      bid?: {
        orgao?: string;
        numeroProcesso?: string;
        numeroEdital?: string;
        licitacao?: {
          importJob?: {
            company?: {
              name: string;
            };
          };
        };
      };
    };
  };
}

export default function EmpenhoDetailPage() {
  const params = useParams();
  const [commitment, setCommitment] = useState<Commitment | null>(null);
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(true);
  const [isEditingInfo, setIsEditingInfo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingInfo, setSavingInfo] = useState(false);
  const [showBaixarModal, setShowBaixarModal] = useState(false);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [baixaDescricao, setBaixaDescricao] = useState('');
  const [baixando, setBaixando] = useState(false);
  const [baixaError, setBaixaError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    transporte: '',
    dataColeta: '',
    dataEntrega: '',
    responsavelRecebimento: '',
    obs: ''
  });
  const [infoFormData, setInfoFormData] = useState({
    numero: '',
    data: '',
    orgao: '',
    secretaria: '',
    departamento: ''
  });

  useEffect(() => {
    const fetchCommitment = async () => {
      try {
        const response = await fetch(`/api/commitments/${params.id}`);
        if (response.ok) {
          const data = await response.json();
          setCommitment(data);
          setFormData({
            transporte: data.transporte || '',
            dataColeta: data.dataColeta ? data.dataColeta.split('T')[0] : '',
            dataEntrega: data.dataEntrega ? data.dataEntrega.split('T')[0] : '',
            responsavelRecebimento: data.responsavelRecebimento || '',
            obs: data.obs || ''
          });
          setInfoFormData({
            numero: data.numero || '',
            data: data.data ? data.data.split('T')[0] : '',
            orgao: data.ata?.proposal?.bid?.orgao || '',
            secretaria: data.ata?.secretaria || '',
            departamento: data.ata?.departamento || ''
          });
        }
      } catch (error) {
        console.error('Error fetching commitment:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchCommitment();
  }, [params.id]);

  useEffect(() => {
    fetch('/api/bank-accounts')
      .then((r) => r.ok ? r.json() : { accounts: [] })
      .then((d) => {
        const ativos = (d.accounts || []).filter((a: BankAccount) => a.ativo);
        setBankAccounts(ativos);
        if (ativos.length > 0) setSelectedAccountId(ativos[0].id);
      })
      .catch(() => {});
  }, []);

  const handleBaixar = async () => {
    if (!selectedAccountId) {
      setBaixaError('Selecione uma conta bancária.');
      return;
    }
    setBaixando(true);
    setBaixaError(null);
    try {
      const res = await fetch(`/api/commitments/${params.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pagar: true, accountId: selectedAccountId, descricao: baixaDescricao || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBaixaError(data.error || 'Erro ao baixar empenho.');
        return;
      }
      setCommitment(data);
      setShowBaixarModal(false);
    } catch {
      setBaixaError('Erro ao conectar ao servidor.');
    } finally {
      setBaixando(false);
    }
  };

  if (loading) {
    return (
      <div className="container mx-auto p-6">
        <p>Carregando...</p>
      </div>
    );
  }

  if (!commitment) {
    return (
      <div className="container mx-auto p-6">
        <p>Empenho não encontrado</p>
      </div>
    );
  }


  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    }).format(value);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const response = await fetch(`/api/commitments/${params.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transporte: formData.transporte || null,
          dataColeta: formData.dataColeta ? new Date(formData.dataColeta).toISOString() : null,
          dataEntrega: formData.dataEntrega ? new Date(formData.dataEntrega).toISOString() : null,
          responsavelRecebimento: formData.responsavelRecebimento || null,
          obs: formData.obs || null
        })
      });

      if (response.ok) {
        const updated = await response.json();
        setCommitment(updated);
        setIsEditing(false);
      } else {
        alert('Erro ao salvar informações de entrega');
      }
    } catch (error) {
      console.error('Error saving delivery info:', error);
      alert('Erro ao salvar informações de entrega');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInfo = async () => {
    setSavingInfo(true);
    try {
      const response = await fetch(`/api/commitments/${params.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          info: {
            numero: infoFormData.numero || null,
            data: infoFormData.data ? new Date(infoFormData.data).toISOString() : null,
            orgao: infoFormData.orgao || null,
            secretaria: infoFormData.secretaria || null,
            departamento: infoFormData.departamento || null
          }
        })
      });

      if (response.ok) {
        const updated = await response.json();
        setCommitment(updated);
        setInfoFormData({
          numero: updated.numero || '',
          data: updated.data ? updated.data.split('T')[0] : '',
          orgao: updated.ata?.proposal?.bid?.orgao || '',
          secretaria: updated.ata?.secretaria || '',
          departamento: updated.ata?.departamento || ''
        });
        setIsEditingInfo(false);
      } else {
        alert('Erro ao salvar informações do empenho');
      }
    } catch (error) {
      console.error('Error saving commitment info:', error);
      alert('Erro ao salvar informações do empenho');
    } finally {
      setSavingInfo(false);
    }
  };

  const handleCancelInfo = () => {
    setInfoFormData({
      numero: commitment.numero || '',
      data: commitment.data ? commitment.data.split('T')[0] : '',
      orgao: commitment.ata?.proposal?.bid?.orgao || '',
      secretaria: commitment.ata?.secretaria || '',
      departamento: commitment.ata?.departamento || ''
    });
    setIsEditingInfo(false);
  };

  return (
    <>
    <div className="container mx-auto p-6 space-y-6">
      <div className="flex justify-between items-start">
        <div>
          <h1 className="text-3xl font-bold mb-2">Empenho: {commitment.numero}</h1>
          <div className="text-sm text-muted-foreground space-y-1">
            <p><strong>Empresa:</strong> {commitment.ata.proposal?.bid?.licitacao?.importJob?.company?.name || 'N/A'}</p>
            <p><strong>Processo:</strong> {commitment.ata.proposal?.bid?.numeroProcesso || 'N/A'}</p>
            <p><strong>Edital:</strong> {commitment.ata.proposal?.bid?.numeroEdital || 'N/A'}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="text-lg px-4 py-2">
            ATA: {commitment.ata.numero}
          </Badge>
          {commitment.status !== 'pago' && (
            <Button
              type="button"
              size="sm"
              className="bg-green-600 hover:bg-green-700 text-white"
              onClick={() => { setBaixaError(null); setShowBaixarModal(true); }}
            >
              Baixar Empenho
            </Button>
          )}
          <Link href={`/atas/${commitment.ata.id}`}>
            <Button type="button" variant="outline" size="sm">
              Voltar para ATA
            </Button>
          </Link>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Informações do Empenho</CardTitle>
          {!isEditingInfo ? (
            <Button onClick={() => setIsEditingInfo(true)} variant="outline" size="sm">
              Editar
            </Button>
          ) : (
            <div className="flex gap-2">
              <Button onClick={handleSaveInfo} disabled={savingInfo} size="sm">
                {savingInfo ? 'Salvando...' : 'Salvar'}
              </Button>
              <Button onClick={handleCancelInfo} disabled={savingInfo} variant="outline" size="sm">
                Cancelar
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-sm text-muted-foreground">Número do Empenho</p>
              {isEditingInfo ? (
                <input
                  type="text"
                  value={infoFormData.numero}
                  onChange={(e) => setInfoFormData({ ...infoFormData, numero: e.target.value })}
                  className="w-full border rounded px-2 py-1"
                />
              ) : (
                <p className="text-lg font-semibold">{commitment.numero || 'N/A'}</p>
              )}
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Data</p>
              {isEditingInfo ? (
                <input
                  type="date"
                  value={infoFormData.data}
                  onChange={(e) => setInfoFormData({ ...infoFormData, data: e.target.value })}
                  className="w-full border rounded px-2 py-1"
                />
              ) : (
                <p className="text-lg font-semibold">{commitment.data ? formatDate(commitment.data) : 'N/A'}</p>
              )}
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Valor Total</p>
              <p className="text-lg font-semibold">{formatCurrency(commitment.valorTotal)}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">ATA Vinculada</p>
              <p className="text-lg font-semibold">{commitment.ata.numero}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Órgão</p>
              {isEditingInfo ? (
                <input
                  type="text"
                  value={infoFormData.orgao}
                  onChange={(e) => setInfoFormData({ ...infoFormData, orgao: e.target.value })}
                  className="w-full border rounded px-2 py-1"
                />
              ) : (
                <p className="text-lg font-semibold">{commitment.ata.proposal?.bid?.orgao || 'N/A'}</p>
              )}
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Secretaria</p>
              {isEditingInfo ? (
                <input
                  type="text"
                  value={infoFormData.secretaria}
                  onChange={(e) => setInfoFormData({ ...infoFormData, secretaria: e.target.value })}
                  className="w-full border rounded px-2 py-1"
                />
              ) : (
                <p className="text-lg font-semibold">{commitment.ata.secretaria || 'N/A'}</p>
              )}
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Departamento</p>
              {isEditingInfo ? (
                <input
                  type="text"
                  value={infoFormData.departamento}
                  onChange={(e) => setInfoFormData({ ...infoFormData, departamento: e.target.value })}
                  className="w-full border rounded px-2 py-1"
                />
              ) : (
                <p className="text-lg font-semibold">{commitment.ata.departamento || 'N/A'}</p>
              )}
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Status</p>
              <Badge className={commitment.status === 'pago' ? 'bg-blue-600' : commitment.status === 'completo' ? 'bg-green-500' : 'bg-yellow-500'}>
                {commitment.status === 'pago' ? 'PAGO' : commitment.status === 'completo' ? 'COMPLETO' : 'PENDENTE'}
              </Badge>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Itens do Empenho</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-[8px]">
              <thead className="bg-slate-100 border-b">
                <tr>
                  <th className="text-left p-3 font-semibold">ITEM</th>
                  <th className="text-left p-3 font-semibold">DESCRIÇÃO</th>
                  <th className="text-left p-3 font-semibold">UND</th>
                  <th className="text-left p-3 font-semibold">MARCA</th>
                  <th className="text-left p-3 font-semibold">MODELO</th>
                  <th className="text-right p-3 font-semibold">QUANTIDADE</th>
                  <th className="text-right p-3 font-semibold">VALOR UNITÁRIO</th>
                  <th className="text-right p-3 font-semibold">VALOR TOTAL</th>
                </tr>
              </thead>
              <tbody>
                {commitment.items.map((item, index) => (
                  <tr key={item.id} className="border-b hover:bg-slate-50">
                    <td className="p-3">{index + 1}</td>
                    <td className="p-3">{item.ataItem.bidItem.description}</td>
                    <td className="p-3">{item.ataItem.bidItem.unit}</td>
                    <td className="p-3">{item.ataItem.marca || '—'}</td>
                    <td className="p-3">{item.ataItem.modelo || '—'}</td>
                    <td className="p-3 text-right">{item.quantity}</td>
                    <td className="p-3 text-right">{formatCurrency(item.valorUnitario)}</td>
                    <td className="p-3 text-right font-medium">{formatCurrency(item.valorTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Informações de Entrega</CardTitle>
          {!isEditing ? (
            <Button onClick={() => setIsEditing(true)} variant="outline" size="sm">
              Editar
            </Button>
          ) : (
            <div className="flex gap-2">
              <Button onClick={handleSave} disabled={saving} size="sm">
                {saving ? 'Salvando...' : 'Salvar'}
              </Button>
              <Button onClick={() => setIsEditing(false)} variant="outline" size="sm">
                Cancelar
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <label className="text-muted-foreground mb-1 block">Transporte</label>
              {isEditing ? (
                <input
                  type="text"
                  value={formData.transporte}
                  onChange={(e) => setFormData({ ...formData, transporte: e.target.value })}
                  className="w-full border rounded px-2 py-1"
                />
              ) : (
                <p className="font-medium">{commitment?.transporte || '—'}</p>
              )}
            </div>
            <div>
              <label className="text-muted-foreground mb-1 block">Data da Coleta</label>
              {isEditing ? (
                <input
                  type="date"
                  value={formData.dataColeta}
                  onChange={(e) => setFormData({ ...formData, dataColeta: e.target.value })}
                  className="w-full border rounded px-2 py-1"
                />
              ) : (
                <p className="font-medium">{commitment?.dataColeta ? formatDate(commitment.dataColeta) : '—'}</p>
              )}
            </div>
            <div>
              <label className="text-muted-foreground mb-1 block">Data da Entrega</label>
              {isEditing ? (
                <input
                  type="date"
                  value={formData.dataEntrega}
                  onChange={(e) => setFormData({ ...formData, dataEntrega: e.target.value })}
                  className="w-full border rounded px-2 py-1"
                />
              ) : (
                <p className="font-medium">{commitment?.dataEntrega ? formatDate(commitment.dataEntrega) : '—'}</p>
              )}
            </div>
            <div>
              <label className="text-muted-foreground mb-1 block">Responsável pelo Recebimento</label>
              {isEditing ? (
                <input
                  type="text"
                  value={formData.responsavelRecebimento}
                  onChange={(e) => setFormData({ ...formData, responsavelRecebimento: e.target.value })}
                  className="w-full border rounded px-2 py-1"
                />
              ) : (
                <p className="font-medium">{commitment?.responsavelRecebimento || '—'}</p>
              )}
            </div>
          </div>
          <div className="mt-4">
            <label className="text-muted-foreground mb-1 block">Observação</label>
            {isEditing ? (
              <textarea
                value={formData.obs}
                onChange={(e) => setFormData({ ...formData, obs: e.target.value })}
                className="w-full border rounded px-2 py-1"
                rows={4}
              />
            ) : (
              <p className="font-medium text-sm whitespace-pre-wrap">{commitment?.obs || '—'}</p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>

    {/* Modal de baixa */}
    <Dialog open={showBaixarModal} onOpenChange={setShowBaixarModal}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Baixar Empenho</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="bg-slate-50 rounded-lg p-4 flex justify-between items-center">
            <span className="text-sm text-slate-600">Valor a debitar</span>
            <span className="text-lg font-bold">{formatCurrency(commitment.valorTotal)}</span>
          </div>

          {bankAccounts.length === 0 ? (
            <p className="text-sm text-amber-600 bg-amber-50 rounded p-3">
              Nenhuma conta bancária ativa cadastrada. Cadastre uma conta em Configurações → Financeiro.
            </p>
          ) : (
            <div className="space-y-1">
              <label className="text-sm font-medium">Conta bancária</label>
              <select
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                {bankAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.banco} — Ag. {acc.agencia} / C. {acc.conta} ({acc.titular}) — Saldo: {acc.saldoAtual.toLocaleString('pt-BR', { minimumFractionDigits: 2, style: 'currency', currency: 'BRL' })}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1">
            <label className="text-sm font-medium">Observação (opcional)</label>
            <Input
              placeholder={`Pagamento empenho ${commitment.numero || commitment.id}`}
              value={baixaDescricao}
              onChange={(e) => setBaixaDescricao(e.target.value)}
            />
          </div>

          {baixaError && (
            <p className="text-sm text-red-600 bg-red-50 rounded p-3">{baixaError}</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setShowBaixarModal(false)} disabled={baixando}>Cancelar</Button>
          <Button
            className="bg-green-600 hover:bg-green-700 text-white"
            onClick={handleBaixar}
            disabled={baixando || bankAccounts.length === 0}
          >
            {baixando ? 'Processando...' : 'Confirmar Baixa'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}

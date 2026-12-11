'use client';

import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { X } from 'lucide-react';

interface AtaDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  proposal: any;
}

export function AtaDialog({ open, onOpenChange, proposal }: AtaDialogProps) {
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const [dataCadastro, setDataCadastro] = useState(new Date().toISOString().split('T')[0]);
  const [dataInicio, setDataInicio] = useState(new Date().toISOString().split('T')[0]);
  const [dataFim, setDataFim] = useState('');
  const [loading, setLoading] = useState(false);

  // Inicializar todos os itens como selecionados
  useState(() => {
    if (proposal?.items) {
      setSelectedItems(proposal.items.map((item: any) => item.id));
    }
  });

  const toggleItem = (itemId: string) => {
    setSelectedItems(prev =>
      prev.includes(itemId) ? prev.filter(id => id !== itemId) : [...prev, itemId]
    );
  };

  const handleGerarAta = async () => {
    if (selectedItems.length === 0) {
      alert('Selecione pelo menos um item para gerar a ATA');
      return;
    }

    if (!dataFim) {
      alert('Preencha a data de vigência final');
      return;
    }

    setLoading(true);

    try {
      const response = await fetch('/api/atas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proposalId: proposal.id,
          dataInicio,
          dataFim,
          itemIds: selectedItems,
        }),
      });

      if (!response.ok) throw new Error('Erro ao gerar ATA');

      const data = await response.json();
      alert('ATA gerada com sucesso!');
      onOpenChange(false);
      window.location.href = '/atas';
    } catch (error) {
      console.error(error);
      alert('Erro ao gerar ATA');
    } finally {
      setLoading(false);
    }
  };

  if (!proposal) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-screen h-screen max-w-none max-h-none overflow-y-auto text-black">
        <DialogHeader>
          <DialogTitle className="text-black">Gerar ATA de Registro de Preços</DialogTitle>
        </DialogHeader>

        <div className="space-y-6">
          {/* Dados da Licitação */}
          <div className="border rounded-lg p-4 bg-slate-50">
            <h3 className="font-semibold mb-3 text-black">Dados da Licitação</h3>
            <div className="grid grid-cols-2 gap-4 text-sm text-black">
              <div>
                <p className="text-black font-medium">Órgão:</p>
                <p className="font-medium text-black">{proposal.bid?.orgao || '—'}</p>
              </div>
              <div>
                <p className="text-black font-medium">Processo:</p>
                <p className="font-medium text-black">{proposal.bid?.numeroProcesso || '—'}</p>
              </div>
              <div className="col-span-2">
                <p className="text-black font-medium">Descrição:</p>
                <p className="font-medium text-black">{proposal.bid?.title || '—'}</p>
              </div>
              <div>
                <p className="text-black font-medium">Data da Licitação:</p>
                <p className="font-medium text-black">
                  {proposal.bid?.openDate
                    ? new Date(proposal.bid.openDate).toLocaleDateString('pt-BR')
                    : '—'}
                </p>
              </div>
              <div>
                <p className="text-black font-medium">Status:</p>
                <Badge variant={proposal.status === 'WON' ? 'success' : 'secondary'}>
                  {proposal.status}
                </Badge>
              </div>
            </div>
          </div>

          {/* Datas da ATA */}
          <div className="border rounded-lg p-4">
            <h3 className="font-semibold mb-3 text-black">Vigência da ATA</h3>
            <div className="grid grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium mb-1 text-black">Data de Cadastro</label>
                <input
                  type="date"
                  value={dataCadastro}
                  onChange={(e) => setDataCadastro(e.target.value)}
                  className="w-full px-3 py-2 border rounded-md text-black"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1 text-black">Data Início</label>
                <input
                  type="date"
                  value={dataInicio}
                  onChange={(e) => setDataInicio(e.target.value)}
                  className="w-full px-3 py-2 border rounded-md text-black"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1 text-black">Data Fim *</label>
                <input
                  type="date"
                  value={dataFim}
                  onChange={(e) => setDataFim(e.target.value)}
                  className="w-full px-3 py-2 border rounded-md text-black"
                  required
                />
              </div>
            </div>
          </div>

          {/* Tabela de Itens */}
          <div className="border rounded-lg p-4">
            <h3 className="font-semibold mb-3 text-black">Itens Contemplados</h3>
            <p className="text-sm text-black mb-3">
              Selecione os itens que foram contemplados na ATA. {selectedItems.length} de {proposal.items?.length || 0} selecionados.
            </p>
            
            <div className="border rounded-lg overflow-hidden">
              <table className="w-full text-[10px] text-black">
                <thead className="bg-slate-100 border-b">
                  <tr>
                    <th className="py-2 px-3 text-left text-black">Sel.</th>
                    <th className="py-2 px-3 text-left text-black">Item</th>
                    <th className="py-2 px-3 text-left text-black">Descrição</th>
                    <th className="py-2 px-3 text-left text-black">Unidade</th>
                    <th className="py-2 px-3 text-right text-black">Qtd</th>
                    <th className="py-2 px-3 text-right text-black">Valor Unit.</th>
                    <th className="py-2 px-3 text-right text-black">Total</th>
                    <th className="py-2 px-3 text-left text-black">Marca</th>
                    <th className="py-2 px-3 text-left text-black">Modelo</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {proposal.items?.map((item: any, index: number) => {
                    // Prioridade: valorUnitario > valorCotacao > referencePrice
                    const unitPrice = item.valorUnitario || item.valorCotacao || item.bidItem?.referencePrice || 0;
                    const quantity = item.bidItem?.quantity || 0;
                    const totalPrice = unitPrice * quantity;
                    
                    return (
                    <tr key={item.id} className={selectedItems.includes(item.id) ? 'bg-green-50' : 'bg-white'}>
                      <td className="py-2 px-3">
                        <input
                          type="checkbox"
                          checked={selectedItems.includes(item.id)}
                          onChange={() => toggleItem(item.id)}
                          className="w-4 h-4"
                        />
                      </td>
                      <td className="py-2 px-3 text-black">{item.codigoItem || index + 1}</td>
                      <td className="py-2 px-3 text-black">{item.bidItem?.description || '—'}</td>
                      <td className="py-2 px-3 text-black">{item.bidItem?.unit || '—'}</td>
                      <td className="py-2 px-3 text-right text-black">{quantity || '—'}</td>
                      <td className="py-2 px-3 text-right text-black">
                        {unitPrice ? `R$ ${Number(unitPrice).toFixed(2)}` : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-medium text-black">
                        {totalPrice ? `R$ ${Number(totalPrice).toFixed(2)}` : '—'}
                      </td>
                      <td className="py-2 px-3 text-black">{item.marca || '—'}</td>
                      <td className="py-2 px-3 text-black">{item.modelo || '—'}</td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Botões */}
          <div className="flex justify-end gap-2 pt-4 border-t">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
              Cancelar
            </Button>
            <Button onClick={handleGerarAta} disabled={loading}>
              {loading ? 'Gerando...' : 'Gerar ATA'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

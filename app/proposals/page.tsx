"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { useState, useEffect, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Plus, Trash2, Save, Upload, Maximize2, Minimize2, Printer } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import * as XLSX from 'xlsx';

interface Item {
  id: string;
  lote: string;
  item: string;
  descricao: string;
  quantidade: string;
  valorOrcado: string;
  valorUnitario: string;
  marca: string;
  modelo: string;
  valorUnitMinimo: string;
  valorIntervaloMinimo: string;
  valorVenda: string;
  custo: string;
  link: string;
  paraAta?: boolean;
}

function ProposalsPage() {
  const searchParams = useSearchParams();
  const bidId = searchParams?.get('bidId');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  
  const [licitacao, setLicitacao] = useState<any>(null);
  const [company, setCompany] = useState<any>(null);
  const [actualBidId, setActualBidId] = useState<string | null>(null); // ID do modelo Bid (diferente do licitacao.id)
  const [proposals, setProposals] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [observacao, setObservacao] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [itemsParaAta, setItemsParaAta] = useState<Set<string>>(new Set());
  const [items, setItems] = useState<Item[]>([{
    id: '1',
    lote: '',
    item: '1',
    descricao: '',
    quantidade: '',
    valorOrcado: '',
    valorUnitario: '',
    marca: '',
    modelo: '',
    valorUnitMinimo: '',
    valorIntervaloMinimo: '',
    valorVenda: '',
    custo: '',
    link: '',
    paraAta: false
  }]);

  useEffect(() => {
    if (bidId) {
      fetch(`/api/bids/${bidId}`)
        .then(res => res.json())
        .then(data => {
          setLicitacao(data.licitacao);
          // Guardar empresa (importJob.company tem prioridade sobre bid.company)
          setCompany(data.licitacao?.importJob?.company || data.licitacao?.bid?.company || null);
          
          // Sempre guardar o bid.id real para uso no POST de salvar
          if (data.licitacao?.bid?.id) {
            setActualBidId(data.licitacao.bid.id);
          }

          // Carregar items do Bid
          if (data.licitacao?.bid?.items && data.licitacao.bid.items.length > 0) {
            // Usar bid.id (ID do modelo Bid) para buscar proposals existentes
            const actualBidId = data.licitacao.bid.id;
            return fetch(`/api/proposals?bidId=${actualBidId}`)
              .then(res => res.json())
              .then(proposalsData => {
                const existingProposalItems = proposalsData.proposals?.[0]?.items || [];
                
                // Mesclar dados de BidItem com ProposalItem
                const bidItems = data.licitacao.bid.items.map((bidItem: any, index: number) => {
                  // Encontrar ProposalItem correspondente pelo bidItemId
                  const existingItem = existingProposalItems.find((pi: any) => pi.bidItemId === bidItem.id);
                  
                  return {
                    id: bidItem.id,
                    lote: existingItem?.loteItem || '',
                    item: (index + 1).toString(),
                    descricao: bidItem.description || '',
                    quantidade: existingItem?.quantidadeItem?.toString() || bidItem.quantity?.toString() || '',
                    valorOrcado: existingItem?.valorOrcado?.toString() || bidItem.referencePrice?.toString() || '',
                    valorUnitario: existingItem?.valorUnitario?.toString() || '',
                    marca: existingItem?.marca || '',
                    modelo: existingItem?.modelo || '',
                    valorUnitMinimo: existingItem?.vlrUnitMinimo?.toString() || '',
                    valorIntervaloMinimo: existingItem?.valorIntervaloMinimo?.toString() || '',
                    valorVenda: existingItem?.valorTotal?.toString() || '',
                    custo: '',
                    link: existingItem?.link || '',
                    paraAta: false
                  };
                });
                setItems(bidItems);
                setLoading(false);
              });
          }
          
          setLoading(false);
        })
        .catch(err => {
          console.error('Erro ao carregar licitação:', err);
          setLoading(false);
        });
    } else {
      // Buscar lista de propostas
      fetch('/api/proposals')
        .then(res => res.json())
        .then(data => {
          setProposals(data.proposals || []);
          setLoading(false);
        })
        .catch(err => {
          console.error('Erro ao carregar propostas:', err);
          setLoading(false);
        });
    }
  }, [bidId]);

  // eslint-disable-next-line react-hooks/purity
  const getDisplayStatus = (proposal: any) => {
    const openDateRaw = proposal?.bid?.openDate;
    if (openDateRaw) {
      const openDate = new Date(openDateRaw);
      if (!Number.isNaN(openDate.getTime())) {
        // eslint-disable-next-line react-hooks/purity
        const diffDays = (Date.now() - openDate.getTime()) / (1000 * 60 * 60 * 24);
        if (diffDays > 365) {
          return "VENCIDA";
        }
        if (proposal.status === "VENCIDA") {
          return "EM_PREPARACAO";
        }
      }
    }

    return proposal.status;
  };

  const addRow = () => {
    const newId = (items.length + 1).toString();
    setItems([...items, {
      id: newId,
      lote: '',
      item: newId,
      descricao: '',
      quantidade: '',
      valorOrcado: '',
      valorUnitario: '',
      marca: '',
      modelo: '',
      valorUnitMinimo: '',
      valorIntervaloMinimo: '',
      valorVenda: '',
      custo: '',
      link: ''
    }]);
  };

  const removeRow = (id: string) => {
    setItems(items.filter(item => item.id !== id));
    // Remover da seleção de ATA se existia
    const newSelection = new Set(itemsParaAta);
    newSelection.delete(id);
    setItemsParaAta(newSelection);
  };

  const toggleItemParaAta = (id: string) => {
    const newSelection = new Set(itemsParaAta);
    if (newSelection.has(id)) {
      newSelection.delete(id);
    } else {
      newSelection.add(id);
    }
    setItemsParaAta(newSelection);
  };

  const updateItem = (id: string, field: keyof Item, value: string) => {
    setItems(items.map(item => {
      if (item.id === id) {
        const updatedItem = { ...item, [field]: value };
        // Se o campo alterado é CUSTO, calcula automaticamente VALOR VENDA = CUSTO * 1.5
        if (field === 'custo' && value) {
          const custoNum = parseFloat(value) || 0;
          updatedItem.valorVenda = (custoNum * 1.5).toString();
        }
        return updatedItem;
      }
      return item;
    }));
  };

  const handleSave = async () => {
    if (!bidId) {
      alert('Erro: Licitação não encontrada');
      return;
    }

    try {
      // Validar se há itens
      if (items.length === 0 || !items.some(i => i.descricao.trim())) {
        alert('Adicione pelo menos um item à proposta');
        return;
      }

      // Validar campos obrigatórios por item
      const incompletos = items.filter(i => i.descricao.trim() && (
        !i.quantidade || parseFloat(i.quantidade) <= 0 ||
        !i.marca.trim() ||
        !i.modelo.trim() ||
        (!i.valorUnitario || parseFloat(i.valorUnitario) <= 0)
      ));
      if (incompletos.length > 0) {
        const nums = incompletos.map((_, idx) => items.indexOf(incompletos[idx]) + 1).join(', ');
        alert(`Preencha Quantidade, Marca, Modelo e Valor Unit. nos itens: ${nums}`);
        return;
      }

      console.log('Iniciando salvamento com bidId:', bidId, 'actualBidId:', actualBidId);
      const payload = {
        bidId: actualBidId || bidId,
        observacao,
        items: items.map(item => ({
          lote: item.lote,
          item: item.item,
          descricao: item.descricao,
          quantidade: parseFloat(item.quantidade) || 0,
          valorOrcado: parseFloat(item.valorOrcado) || 0,
          valorUnitario: parseFloat(item.valorUnitario) || 0,
          marca: item.marca,
          modelo: item.modelo,
          valorUnitMinimo: parseFloat(item.valorUnitMinimo) || 0,
          valorIntervaloMinimo: parseFloat(item.valorIntervaloMinimo) || 0,
          valorVenda: parseFloat(item.valorVenda) || 0,
          custo: parseFloat(item.custo) || 0,
          link: item.link
        }))
      };
      
      console.log('Payload enviado:', JSON.stringify(payload, null, 2));

      // Criar proposta com itens
      const response = await fetch('/api/proposals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      console.log('Response status:', response.status);
      const data = await response.json();
      console.log('Response data:', data);

      if (response.ok) {
        // Se há itens selecionados para ATA, criar a ATA automaticamente
        if (itemsParaAta.size > 0) {
          const ataResponse = await fetch(`/api/proposals/${data.proposal.id}/generate-ata`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              itemIds: data.proposal.items
                .filter((item: any) => itemsParaAta.has(items.find(i => i.descricao === item.descricaoItem)?.id || ''))
                .map((item: any) => item.id)
            })
          });

          if (!ataResponse.ok) {
            console.warn('Erro ao gerar ATA automaticamente');
          }
        }

        alert('Proposta salva com sucesso!');
        window.location.href = `/proposals/${data.proposal.id}`;
      } else {
        alert(`Erro ao salvar: ${data.error || 'Erro desconhecido'}`);
      }
    } catch (error) {
      console.error('Erro ao salvar proposta:', error);
      alert(`Erro ao salvar proposta: ${error instanceof Error ? error.message : 'Erro desconhecido'}`);
    }
  };

  const handlePrintProposta = () => {
    const c = company || {} as any;
    const l = licitacao || {} as any;

    const formatBRL = (v: number) =>
      v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

    const numeroPorExtenso = (n: number): string => {
      if (n === 0) return 'zero';
      const unidades = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove',
        'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
      const dezenas = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
      const centenas = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos',
        'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

      const inteiroStr = (num: number): string => {
        if (num === 0) return '';
        if (num === 100) return 'cem';
        if (num < 20) return unidades[num];
        if (num < 100) {
          const d = Math.floor(num / 10);
          const u = num % 10;
          return dezenas[d] + (u ? ' e ' + unidades[u] : '');
        }
        const cc = Math.floor(num / 100);
        const resto = num % 100;
        return centenas[cc] + (resto ? ' e ' + inteiroStr(resto) : '');
      };

      const inteiro = Math.floor(n);
      const centavos = Math.round((n - inteiro) * 100);
      let resultado = '';

      if (inteiro >= 1_000_000) {
        const mi = Math.floor(inteiro / 1_000_000);
        const resto = inteiro % 1_000_000;
        resultado += inteiroStr(mi) + (mi === 1 ? ' milhão' : ' milhões');
        if (resto) resultado += ' e ' + numeroPorExtenso(resto);
      } else if (inteiro >= 1000) {
        const mil = Math.floor(inteiro / 1000);
        const resto = inteiro % 1000;
        resultado += (mil === 1 ? 'mil' : inteiroStr(mil) + ' mil');
        if (resto) resultado += ' e ' + inteiroStr(resto);
      } else {
        resultado = inteiroStr(inteiro);
      }

      if (resultado && centavos) {
        resultado += ' reais e ' + inteiroStr(centavos) + (centavos === 1 ? ' centavo' : ' centavos');
      } else if (resultado) {
        resultado += inteiro === 1 ? ' real' : ' reais';
      } else if (centavos) {
        resultado = inteiroStr(centavos) + (centavos === 1 ? ' centavo' : ' centavos');
      }

      return resultado;
    };

    // Mapa de unidade por id do item (busca em licitacao.bid.items)
    const unitMap: Record<string, string> = {};
    if (l.bid?.items) {
      l.bid.items.forEach((bi: any) => { unitMap[bi.id] = bi.unit || 'UND'; });
    }

    const totalGeral = items.reduce((acc, item) => {
      const vv = parseFloat(item.valorVenda) || (parseFloat(item.valorUnitario) * parseFloat(item.quantidade)) || 0;
      return acc + vv;
    }, 0);

    // Extrair info do edital (mesma lógica do render)
    const resumo = l.resumoCompleto || '';
    const extractR = (label: string) => {
      const m = resumo.match(new RegExp(label + ':\\s*([^\\n]+)', 'i'));
      return m?.[1]?.replace(/\*\*/g, '').trim() || '';
    };
    const edital =
      l.numeroEdital ||
      l.cabecalho?.numeroEdital ||
      l.dadosEstruturados?.cabecalho?.numeroEdital ||
      extractR('N[úu]mero\\s+do\\s+Edital') || '';
    const modalidade =
      l.cabecalho?.modalidade ||
      l.dadosEstruturados?.cabecalho?.modalidade ||
      extractR('Modalidade(?:\\s+de\\s+Licita(?:ç|c)[aã]o)?') ||
      'Pregão Eletrônico';
    const orgao = l.orgao || '';
    const hoje = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
    const validadeProposta = c.validadeProposta || '60';
    const validadeNum = parseInt(validadeProposta, 10) || 60;

    const tableRows = items
      .filter(item => item.descricao)
      .map((item, idx) => {
        const qty = parseFloat(item.quantidade) || 0;
        const unit = unitMap[item.id] || 'UND';
        const valorUnit = parseFloat(item.valorUnitario) || 0;
        const valorTotal = parseFloat(item.valorVenda) || valorUnit * qty;
        const marca = [item.marca, item.modelo].filter(Boolean).join(' ');
        return `
      <tr>
        <td class="center">${idx + 1}</td>
        <td>${item.descricao}</td>
        <td class="center">${unit}</td>
        <td class="center">${qty.toLocaleString('pt-BR')}</td>
        <td class="right">${formatBRL(valorUnit)}</td>
        <td class="right">${formatBRL(valorTotal)}</td>
        <td class="center">${marca || '—'}</td>
      </tr>`;
      })
      .join('');

    const enderecoCompleto = [
      c.endereco,
      c.numero ? `nº ${c.numero}` : null,
      c.bairro,
      c.cep ? `CEP ${c.cep}` : null,
      c.cidade ? `${c.cidade}${c.uf ? '/' + c.uf : ''}` : c.uf || null,
    ].filter(Boolean).join(', ');

    // Logo da empresa — posição escolhida no cadastro (topo, canto, marca d'água, rodapé)
    const logoPos = c.logoPosicao || 'topo-esquerda';
    const logoTopHtml = c.logoData && logoPos.startsWith('topo')
      ? `<div style="text-align:${logoPos === 'topo-centro' ? 'center' : logoPos === 'topo-direita' ? 'right' : 'left'};margin-bottom:10px"><img src="${c.logoData}" alt="" style="max-height:70px;max-width:220px"></div>`
      : '';
    const logoMarcaDaguaHtml = c.logoData && logoPos === 'marca-dagua'
      ? `<img src="${c.logoData}" alt="" style="position:fixed;top:35%;left:50%;transform:translate(-50%,-50%);opacity:0.08;max-width:65%;z-index:0;pointer-events:none">`
      : '';
    const logoRodapeHtml = c.logoData && logoPos === 'rodape'
      ? `<div style="text-align:center;margin-top:36px"><img src="${c.logoData}" alt="" style="max-height:50px;max-width:180px"></div>`
      : '';

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<title>Proposta Comercial – ${edital}</title>
<style>
* { box-sizing: border-box; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 10pt; color: #000; margin: 0; padding: 15mm 20mm; }
h2 { text-align: center; font-size: 13pt; margin: 0 0 2px 0; text-transform: uppercase; }
h3 { font-size: 10pt; font-weight: bold; margin: 14px 0 4px 0; text-transform: uppercase; border-bottom: 1px solid #000; padding-bottom: 2px; }
p { margin: 2px 0; line-height: 1.5; }
table { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 9pt; }
th, td { border: 1px solid #555; padding: 4px 6px; vertical-align: top; }
th { background: #e8e8e8; font-weight: bold; text-align: center; }
.center { text-align: center; }
.right { text-align: right; }
.total td { font-weight: bold; background: #f4f4f4; }
.signature { margin-top: 50px; text-align: center; }
@media print { body { padding: 8mm 12mm; } @page { margin: 8mm; } }
</style>
</head>
<body>
${logoMarcaDaguaHtml}
${logoTopHtml}
<h2>${orgao}</h2>
<p style="text-align:center;margin:0">A/C: SR. PREGOEIRO</p>
<p style="text-align:center;margin:4px 0 14px"><strong>${modalidade.toUpperCase()} Nº. ${edital}</strong></p>

<h3>Dados do Licitante</h3>
<p><strong>Nome do Licitante:</strong> ${c.name || ''}</p>
<p><strong>CNPJ:</strong> ${c.cnpj || ''}${c.ie ? '&emsp;<strong>I.E.:</strong> ' + c.ie : ''}</p>
${enderecoCompleto ? `<p><strong>Endereço:</strong> ${enderecoCompleto}</p>` : ''}
${c.telefone || c.email ? `<p>${c.telefone ? '<strong>Telefone:</strong> ' + c.telefone : ''}${c.telefone && c.email ? ' – ' : ''}${c.email ? '<strong>E-mail:</strong> ' + c.email : ''}</p>` : ''}

<h3>Dados Bancários</h3>
<p><strong>Razão Social:</strong> ${c.name || ''}</p>
${c.banco ? `<p>${c.banco}</p>` : ''}
${c.agencia ? `<p><strong>Agência:</strong> ${c.agencia}</p>` : ''}
${c.conta ? `<p><strong>C/C:</strong> ${c.conta}</p>` : ''}
<p><strong>CNPJ:</strong> ${c.cnpj || ''}</p>
${c.pix ? `<p><strong>Chave PIX:</strong> ${c.pix}</p>` : ''}
${enderecoCompleto ? `<p><strong>Endereço para Correspondência:</strong> ${enderecoCompleto}</p>` : ''}

${c.representanteNome ? `
<h3>Representante Legal</h3>
<p><strong>Representante:</strong> ${c.representanteNome}${c.representanteNacionalidade ? ', Nac. ' + c.representanteNacionalidade : ''}${c.representanteEstadoCivil ? ', Est. Civil: ' + c.representanteEstadoCivil + '.' : '.'}</p>
${c.representanteRg || c.representanteCpf ? `<p>${c.representanteRg ? '<strong>Carteira de Identidade:</strong> ' + c.representanteRg + (c.representanteRgOrgao ? ' ' + c.representanteRgOrgao : '') : ''}${c.representanteRg && c.representanteCpf ? ' e ' : ''}${c.representanteCpf ? '<strong>CPF:</strong> ' + c.representanteCpf : ''}</p>` : ''}
${c.representanteCargo ? `<p><strong>Cargo:</strong> ${c.representanteCargo}</p>` : ''}
${c.representanteTelefone ? `<p><strong>Telefone:</strong> ${c.representanteTelefone}</p>` : ''}
${c.representanteEndereco ? `<p>${c.representanteEndereco}</p>` : ''}
` : ''}

<h3>Declaração</h3>
<p>Declaramos que examinamos, conhecemos e nos submetemos a todas as condições contidas no edital da licitação em referência, bem como verificamos todas as especificações nele contidas, não havendo quaisquer divergências nas informações, documentos e anexos que o compõem.</p>
<p>Declaramos, ainda, que estamos plenamente de acordo com as condições estabelecidas no edital e seus anexos e que cumpriremos todos os prazos e condições neles exigidos.</p>

<h3>Proposta Comercial</h3>
<table>
  <thead>
    <tr>
      <th style="width:4%">Item</th>
      <th>Especificação</th>
      <th style="width:5%">UND</th>
      <th style="width:7%">Quant.</th>
      <th style="width:13%">Valor Unit. (R$)</th>
      <th style="width:13%">Valor Total (R$)</th>
      <th style="width:12%">Marca</th>
    </tr>
  </thead>
  <tbody>
    ${tableRows}
  </tbody>
  <tfoot>
    <tr class="total">
      <td colspan="5" class="right"><strong>TOTAL GERAL</strong></td>
      <td class="right"><strong>${formatBRL(totalGeral)}</strong></td>
      <td></td>
    </tr>
  </tfoot>
</table>
<p style="margin-top:8px"><strong>Valor Total da Proposta: ${formatBRL(totalGeral)} (${numeroPorExtenso(totalGeral)}).</strong></p>

<h3>Condições</h3>
<p><strong>Validade da Proposta:</strong> ${validadeProposta} (${numeroPorExtenso(validadeNum)}) dias corridos, a contar da data de abertura da sessão pública.</p>
<p><strong>Prazo e Local de Entrega:</strong> Conforme Termo de Referência.</p>

<h3>Declarações</h3>
<p>a) Que inexistem fatos impeditivos para a habilitação na presente licitação;</p>
<p>b) Que não empregamos menor de dezoito anos em trabalho noturno, perigoso ou insalubre e não empregamos menor de dezesseis anos;</p>
<p>c) Que as informações prestadas são verídicas e que o declarante se responsabiliza civil e penalmente por sua veracidade;</p>
<p>d) Que a empresa não está suspensa do direito de participar de licitações ou contratar com a administração pública;</p>
<p>e) Que os documentos e declarações constantes na proposta foram expedidos pela administração da empresa e que os dados aqui contidos são verdadeiros.</p>

<div class="signature">
  <p style="margin-top:60px">_______________________________</p>
  <p><strong>${c.representanteNome || c.name || ''}</strong></p>
  ${c.representanteCargo ? `<p>${c.representanteCargo}</p>` : ''}
  <p>${c.cnpj ? 'CNPJ: ' + c.cnpj : ''}</p>
  <p>${hoje}</p>
</div>
${logoRodapeHtml}
</body>
</html>`;

    const win = window.open('', '_blank');
    if (!win) {
      alert('Por favor, habilite pop-ups para imprimir a proposta.');
      return;
    }
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 600);
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen();
      setIsFullscreen(true);
    } else {
      document.exitFullscreen();
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const handleImportExcel = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = e.target?.result;
        const workbook = XLSX.read(data, { type: 'binary' });
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];

        // Ignorar primeira linha (cabeçalho)
        const rows = jsonData.slice(1).filter(row => row.length > 0);
        
        const importedItems: Item[] = rows.map((row, index) => ({
          id: (index + 1).toString(),
          lote: String(row[0] || ''),
          item: String(row[1] || ''),
          descricao: String(row[2] || ''),
          quantidade: String(row[3] || ''),
          valorOrcado: String(row[4] || ''),
          valorUnitario: String(row[5] || ''),
          marca: String(row[6] || ''),
          modelo: String(row[7] || ''),
          valorUnitMinimo: String(row[8] || ''),
          valorIntervaloMinimo: String(row[9] || ''),
          valorVenda: String(row[10] || ''),
          custo: String(row[11] || ''),
          link: String(row[12] || '')
        }));

        if (importedItems.length > 0) {
          setItems(importedItems);
        }
      } catch (error) {
        console.error('Erro ao importar Excel:', error);
        alert('Erro ao importar planilha. Verifique o formato do arquivo.');
      }
    };
    reader.readAsBinaryString(file);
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

  if (!bidId) {
    const formatSearchDate = (value?: string | null) => {
      if (!value) return "";
      const asDate = new Date(value);
      if (!Number.isNaN(asDate.getTime())) {
        return asDate.toLocaleDateString('pt-BR');
      }
      return String(value);
    };

    const normalizedSearch = searchTerm.trim().toLowerCase();
    const filteredProposals = normalizedSearch
      ? proposals.filter((proposal: any) => {
          const company = proposal.bid?.company?.name || "";
          const orgao = proposal.bid?.orgao || "";
          const processo = proposal.bid?.numeroProcesso || "";
          const edital = proposal.bid?.numeroEdital || "";
          const encerramento = formatSearchDate(proposal.bid?.openDate);
          const dataEncerramento = formatSearchDate(proposal.bid?.closeDate);
          const dataCriacao = formatSearchDate(proposal.createdAt);

          const haystack = [
            company,
            orgao,
            processo,
            edital,
            encerramento,
            dataEncerramento,
            dataCriacao,
          ]
            .join(" ")
            .toLowerCase();

          return haystack.includes(normalizedSearch);
        })
      : proposals;

    const openProposals = filteredProposals.filter(
      (proposal: any) => getDisplayStatus(proposal) !== "VENCIDA"
    );
    const expiredProposals = filteredProposals.filter(
      (proposal: any) => getDisplayStatus(proposal) === "VENCIDA"
    );

    const renderProposalsTable = (list: any[]) => (
      <div className="border rounded-2xl overflow-hidden">
        <Table className="text-[11px]">
          <THead>
            <TR>
              <TH className="text-left">Empresa</TH>
              <TH className="text-left">Órgão</TH>
              <TH className="text-left">Processo</TH>
              <TH className="text-left">Edital</TH>
              <TH className="text-left">Encerramento</TH>
              <TH className="text-left">Itens</TH>
              <TH className="text-left">Data de Criação</TH>
              <TH className="text-left">Status</TH>
              <TH className="text-left">Ação</TH>
            </TR>
          </THead>
          <TBody>
            {list.map((proposal: any) => (
              <TR key={proposal.id}>
                <TD className="text-slate-600 whitespace-nowrap">
                  {proposal.bid?.company?.name || "—"}
                </TD>
                <TD>
                  <a
                    href={`/proposals/${proposal.id}`}
                    className="text-blue-600 hover:underline font-medium"
                  >
                    {proposal.bid?.orgao || "—"}
                  </a>
                </TD>
                <TD className="text-slate-600">{proposal.bid?.numeroProcesso || "—"}</TD>
                <TD className="text-slate-600">{proposal.bid?.numeroEdital || "—"}</TD>
                <TD className="text-slate-600 whitespace-nowrap">
                  {proposal.bid?.openDate
                    ? new Date(proposal.bid.openDate).toLocaleDateString('pt-BR')
                    : "—"
                  }
                </TD>
                <TD>
                  <Badge variant="info">{proposal.items?.length || 0}</Badge>
                </TD>
                <TD className="text-slate-600 whitespace-nowrap">
                  {new Date(proposal.createdAt).toLocaleDateString('pt-BR')}
                </TD>
                <TD>
                  {(() => {
                    const displayStatus = getDisplayStatus(proposal);
                    const badgeVariant = displayStatus === "VENCIDA" ? "destructive" : "success";
                    const badgeLabel = displayStatus === "VENCIDA" ? "VENCIDA" : "A VENCER";
                    return (
                      <Badge variant={badgeVariant} className="whitespace-nowrap">
                        {badgeLabel}
                      </Badge>
                    );
                  })()}
                </TD>
                <TD>
                  <Button asChild size="sm" variant="outline">
                    <a href={`/proposals/${proposal.id}`}>Ver</a>
                  </Button>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </div>
    );

    return (
      <div className="space-y-5">
        <PageHeader
          title="Propostas"
          subtitle="Gerenciamento de propostas comerciais"
          breadcrumbs={[{ label: "Início", href: "/" }, { label: "Propostas" }]}
          actions={
            <Button asChild size="sm">
              <Link href="/bids">Nova Proposta</Link>
            </Button>
          }
        />

        <Card>
          <CardHeader>
            <CardTitle>Lista de Propostas</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por empresa, órgão, processo, edital, encerramento, data de encerramento ou criação"
                className="h-9 md:max-w-xl"
              />
            </div>
            {openProposals.length === 0 ? (
              <div className="text-center py-12 text-slate-600">
                <p className="mb-4">Nenhuma proposta em aberto para o filtro informado.</p>
                <Button asChild variant="outline">
                  <Link href="/bids">Criar primeira proposta</Link>
                </Button>
              </div>
            ) : (
              renderProposalsTable(openProposals)
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Lista de Propostas Vencidas</CardTitle>
          </CardHeader>
          <CardContent>
            {expiredProposals.length === 0 ? (
              <div className="text-center py-12 text-slate-600">
                <p className="mb-4">Nenhuma proposta vencida para o filtro informado.</p>
              </div>
            ) : (
              renderProposalsTable(expiredProposals)
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  // Helpers para extrair do resumoCompleto quando campos estruturados estiverem vazios
  const resumo = licitacao?.resumoCompleto || '';
  const extractResumo = (label: string) => {
    const m = resumo.match(new RegExp(label + ':\\s*([^\\n]+)', 'i'));
    return m?.[1]?.replace(/\*\*/g, '').trim() || null;
  };
  const infoEdital =
    licitacao?.numeroEdital ||
    licitacao?.cabecalho?.numeroEdital ||
    licitacao?.dadosEstruturados?.cabecalho?.numeroEdital ||
    licitacao?.dadosEstruturados?.analise?.resumoExecutivo?.numeroCompleto ||
    extractResumo('N[úu]mero\\s+do\\s+Edital') ||
    extractResumo('N[úu]mero') ||
    '—';
  const infoModalidade =
    licitacao?.cabecalho?.modalidade ||
    licitacao?.dadosEstruturados?.cabecalho?.modalidade ||
    licitacao?.dadosEstruturados?.analise?.resumoExecutivo?.modalidade ||
    extractResumo('Modalidade(?:\\s+de\\s+Licita(?:ç|c)[aã]o)?') ||
    '—';
  const infoValor =
    licitacao?.dadosEstruturados?.analise?.resumoExecutivo?.valorEstimadoTotal ||
    licitacao?.dadosEstruturados?.cabecalho?.valorEstimado ||
    licitacao?.cabecalho?.valorEstimado ||
    licitacao?.dadosEstruturados?.valorEstimadoTotal ||
    extractResumo('Valor\\s+Estimado(?:\\s+Total)?') ||
    '—';
  const infoObjeto =
    licitacao?.bloco2_objeto ||
    licitacao?.dadosEstruturados?.analise?.bloco2_objeto?.descricaoLiteral ||
    licitacao?.dadosEstruturados?.objeto ||
    licitacao?.dadosEstruturados?.analise?.resumoExecutivo?.objeto ||
    extractResumo('Objeto(?:\\s+do\\s+Certame)?') ||
    '—';

  return (
    <div ref={containerRef} className="min-h-screen w-full bg-white overflow-y-auto">
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold text-slate-900">Nova Proposta</h1>
            {licitacao && (
              <div className="flex items-center gap-4 mt-1 text-xs text-slate-600">
                {company && (
                  <>
                    <span className="flex items-center gap-1">
                      <span className="font-medium">Empresa:</span> {company.name}
                    </span>
                    <span className="text-slate-400">|</span>
                  </>
                )}
                <span className="flex items-center gap-1">
                  <span className="font-medium">Órgão:</span> {licitacao.orgao}
                </span>
                <span className="text-slate-400">|</span>
                <span className="flex items-center gap-1">
                  <span className="font-medium">Processo:</span> {licitacao.numeroProcesso || '—'}
                </span>
              </div>
            )}
          </div>
          <div className="flex gap-2">
            <Button onClick={handlePrintProposta} variant="outline" className="gap-2">
              <Printer className="w-4 h-4" />
              Imprimir Proposta
            </Button>
            <Button onClick={toggleFullscreen} variant="outline" className="gap-2">
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              {isFullscreen ? 'Sair' : 'Tela Cheia'}
            </Button>
            <Button onClick={handleSave} className="gap-2">
              <Save className="w-4 h-4" />
              Salvar Proposta
            </Button>
          </div>
        </div>

        {/* Dados da Licitação */}
        {licitacao && (
          <Card className="bg-slate-50 border-slate-200">
            <CardContent className="pt-4">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="text-[10px] font-medium text-slate-500">Número do Edital</label>
                  <p className="text-xs font-semibold text-slate-700 mt-1">{infoEdital}</p>
                </div>
                <div>
                  <label className="text-[10px] font-medium text-slate-500">Modalidade</label>
                  <p className="text-xs font-semibold text-slate-700 mt-1">{infoModalidade}</p>
                </div>
                <div>
                  <label className="text-[10px] font-medium text-slate-500">Valor Estimado</label>
                  <p className="text-xs font-semibold text-slate-700 mt-1">{infoValor}</p>
                </div>
                <div className="md:col-span-4">
                  <label className="text-[10px] font-medium text-slate-500">Objeto</label>
                  <p className="text-[10px] text-slate-700 mt-1">{infoObjeto}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Tabela de Itens - Estilo Excel */}
        <div className="border border-gray-300">
        <div className="bg-gray-100 px-3 py-2 border-b border-gray-300 flex items-center justify-between">
          <span className="text-sm font-semibold text-gray-700">Itens da Proposta</span>
          <div className="flex gap-2">
              <Button 
                onClick={() => fileInputRef.current?.click()} 
                variant="outline" 
                size="sm" 
                className="gap-2"
              >
                <Upload className="w-4 h-4" />
                Importar Excel
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls"
                onChange={handleImportExcel}
                className="hidden"
              />
              <Button onClick={addRow} variant="outline" size="sm" className="gap-2">
                <Plus className="w-4 h-4" />
                Adicionar Item
              </Button>
            </div>
          </div>
          <div className="overflow-x-auto bg-white">
            <table className="w-full" style={{ fontSize: '6px', borderCollapse: 'collapse', tableLayout: 'auto' }}>
              <thead>
                <tr className="bg-gray-50">
                  <th className="border border-gray-300 px-1 py-1 text-[11px] font-semibold text-gray-700" style={{ minWidth: '32px', width: '32px' }}>ATA</th>
                  <th className="border border-gray-300 px-1 py-1 text-[11px] font-semibold text-gray-700" style={{ minWidth: '40px', width: '40px', resize: 'horizontal', overflow: 'auto' }}>LOTE</th>
                  <th className="border border-gray-300 px-1 py-1 text-[11px] font-semibold text-gray-700" style={{ minWidth: '40px', width: '40px', resize: 'horizontal', overflow: 'auto' }}>ITEM</th>
                  <th className="border border-gray-300 px-1 py-1 text-[11px] font-semibold text-gray-700" style={{ minWidth: '200px', resize: 'horizontal', overflow: 'auto' }}>DESCRIÇÃO DO ITEM</th>
                  <th className="border border-gray-300 px-1 py-1 text-[11px] font-semibold text-gray-700" style={{ minWidth: '80px', width: '96px', resize: 'horizontal', overflow: 'auto' }}>QUANTIDADE DO ITEM</th>
                  <th className="border border-gray-300 px-1 py-1 text-[11px] font-semibold text-gray-700" style={{ minWidth: '100px', width: '112px', resize: 'horizontal', overflow: 'auto' }}>VALOR ORÇADO</th>
                  <th className="border border-gray-300 px-1 py-1 text-[11px] font-semibold text-gray-700" style={{ minWidth: '100px', width: '112px', resize: 'horizontal', overflow: 'auto' }}>VALOR UNITÁRIO</th>
                  <th className="border border-gray-300 px-1 py-1 text-[11px] font-semibold text-gray-700" style={{ minWidth: '110px', width: '130px', resize: 'horizontal', overflow: 'auto' }}>MARCA</th>
                  <th className="border border-gray-300 px-1 py-1 text-[11px] font-semibold text-gray-700" style={{ minWidth: '120px', width: '140px', resize: 'horizontal', overflow: 'auto' }}>MODELO</th>
                  <th className="border border-gray-300 px-1 py-1 text-[11px] font-semibold text-gray-700" style={{ minWidth: '100px', width: '112px', resize: 'horizontal', overflow: 'auto', display: 'none' }}>VLR. UNIT. MÍNIMO</th>
                  <th className="border border-gray-300 px-1 py-1 text-[11px] font-semibold text-gray-700" style={{ minWidth: '100px', width: '112px', resize: 'horizontal', overflow: 'auto', display: 'none' }}>VALOR INTERVALO MÍN.</th>
                  <th className="border border-gray-300 px-1 py-1 text-[11px] font-semibold text-gray-700" style={{ minWidth: '100px', width: '112px', resize: 'horizontal', overflow: 'auto' }}>VALOR VENDA</th>
                  <th className="border border-gray-300 px-1 py-1 text-[11px] font-semibold text-gray-700" style={{ minWidth: '80px', width: '96px', resize: 'horizontal', overflow: 'auto' }}>CUSTO</th>
                  <th className="border border-gray-300 px-1 py-1 text-[11px] font-semibold text-gray-700" style={{ minWidth: '100px', width: '128px', resize: 'horizontal', overflow: 'auto' }}>LINK</th>
                  <th className="border border-gray-300 px-1 py-1 text-[11px] font-semibold text-gray-700" style={{ minWidth: '40px', width: '48px' }}></th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="border border-gray-300 p-0 bg-white flex items-center justify-center">
                      <Checkbox
                        checked={itemsParaAta.has(item.id)}
                        onCheckedChange={() => toggleItemParaAta(item.id)}
                        className="m-1"
                      />
                    </td>
                    <td className="border border-gray-300 p-0 bg-white">
                      <Input
                        value={item.lote}
                        onChange={(e) => updateItem(item.id, 'lote', e.target.value)}
                        className="border-0 h-8 text-center rounded-none focus:ring-1 focus:ring-blue-400 text-[11px]"
                      />
                    </td>
                    <td className="border border-gray-300 p-0 bg-white">
                      <Input
                        value={item.item}
                        onChange={(e) => updateItem(item.id, 'item', e.target.value)}
                        className="border-0 h-8 text-center rounded-none focus:ring-1 focus:ring-blue-400 text-[11px]"
                      />
                    </td>
                    <td className="border border-gray-300 p-0 bg-white">
                      <textarea
                        value={item.descricao}
                        onChange={(e) => updateItem(item.id, 'descricao', e.target.value)}
                        rows={Math.max(2, Math.ceil(item.descricao.length / 60))}
                        className="w-full border-0 p-1 rounded-none focus:ring-1 focus:ring-blue-400 text-[11px] resize-none leading-tight bg-white"
                        placeholder="Descrição do item"
                      />
                    </td>
                    <td className="border border-gray-300 p-0 bg-white">
                      <Input
                        value={item.quantidade}
                        onChange={(e) => updateItem(item.id, 'quantidade', e.target.value)}
                        type="number"
                        className="border-0 h-8 rounded-none focus:ring-1 focus:ring-blue-400 text-[11px]"
                      />
                    </td>
                    <td className="border border-gray-300 p-0 bg-white">
                      <Input
                        value={item.valorOrcado}
                        onChange={(e) => updateItem(item.id, 'valorOrcado', e.target.value)}
                        type="number"
                        step="0.01"
                        className="border-0 h-8 rounded-none focus:ring-1 focus:ring-blue-400 text-[11px]"
                      />
                    </td>
                    <td className="border border-gray-300 p-0 bg-white">
                      <Input
                        value={item.valorUnitario}
                        onChange={(e) => updateItem(item.id, 'valorUnitario', e.target.value)}
                        type="number"
                        step="0.01"
                        className="border-0 h-8 rounded-none focus:ring-1 focus:ring-blue-400 text-[11px]"
                      />
                    </td>
                    <td className="border border-gray-300 p-0 bg-white">
                      <Input
                        value={item.marca}
                        onChange={(e) => updateItem(item.id, 'marca', e.target.value)}
                        className="border-0 h-8 rounded-none focus:ring-1 focus:ring-blue-400 text-[11px]"
                      />
                    </td>
                    <td className="border border-gray-300 p-0 bg-white">
                      <Input
                        value={item.modelo}
                        onChange={(e) => updateItem(item.id, 'modelo', e.target.value)}
                        className="border-0 h-8 rounded-none focus:ring-1 focus:ring-blue-400 text-[11px]"
                      />
                    </td>
                    <td className="border border-gray-300 p-0 bg-white" style={{ display: 'none' }}>
                      <Input
                        value={item.valorUnitMinimo}
                        onChange={(e) => updateItem(item.id, 'valorUnitMinimo', e.target.value)}
                        type="number"
                        step="0.01"
                        className="border-0 h-8 rounded-none focus:ring-1 focus:ring-blue-400 text-[11px]"
                      />
                    </td>
                    <td className="border border-gray-300 p-0 bg-white" style={{ display: 'none' }}>
                      <Input
                        value={item.valorIntervaloMinimo}
                        onChange={(e) => updateItem(item.id, 'valorIntervaloMinimo', e.target.value)}
                        type="number"
                        step="0.01"
                        className="border-0 h-8 rounded-none focus:ring-1 focus:ring-blue-400 text-[11px]"
                      />
                    </td>
                    <td className="border border-gray-300 p-0 bg-white">
                      <Input
                        value={item.valorVenda}
                        onChange={(e) => updateItem(item.id, 'valorVenda', e.target.value)}
                        type="number"
                        step="0.01"
                        className="border-0 h-8 rounded-none focus:ring-1 focus:ring-blue-400 text-[11px]"
                      />
                    </td>
                    <td className="border border-gray-300 p-0 bg-white">
                      <Input
                        value={item.custo}
                        onChange={(e) => updateItem(item.id, 'custo', e.target.value)}
                        type="number"
                        step="0.01"
                        className="border-0 h-8 rounded-none focus:ring-1 focus:ring-blue-400 text-[11px]"
                      />
                    </td>
                    <td className="border border-gray-300 p-0 bg-white">
                      <Input
                        value={item.link}
                        onChange={(e) => updateItem(item.id, 'link', e.target.value)}
                        className="border-0 h-8 rounded-none focus:ring-1 focus:ring-blue-400 text-[11px]"
                        placeholder="URL"
                      />
                    </td>
                    <td className="border border-gray-300 p-0 text-center bg-white">
                      {items.length > 1 && (
                        <button
                          onClick={() => removeRow(item.id)}
                          className="text-red-600 hover:text-red-800 p-1"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          
          <div className="px-3 py-2 flex justify-end border-t border-gray-300 bg-gray-50">
            <span className="text-xs font-semibold text-gray-700">
              Total: R$ {(() => {
                const total = items.reduce((sum, item, index) => {
                  const quantidade = parseFloat(item.quantidade) || 0;
                  const valorVenda = parseFloat(item.valorVenda) || 0;
                  const itemTotal = quantidade * valorVenda;
                  console.log(`Item ${index + 1}: quantidade=${quantidade}, valorVenda=${valorVenda}, total=${itemTotal}`);
                  return sum + itemTotal;
                }, 0);
                console.log(`TOTAL GERAL: ${total}`);
                return total.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
              })()}
            </span>
          </div>
        </div>

        {/* Observação */}
        <div className="border border-gray-300 mt-4">
          <div className="bg-gray-100 px-3 py-2 border-b border-gray-300 flex items-center">
            <label className="text-sm font-semibold text-gray-700 whitespace-nowrap">Observação</label>
          </div>
          <div className="p-3 bg-white">
            <textarea
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              placeholder="Adicione observações sobre esta proposta..."
              className="w-full h-64 p-2 border border-gray-300 rounded text-sm focus:ring-1 focus:ring-blue-400 focus:border-blue-400"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

// Wrapper component to handle Suspense boundary for useSearchParams
function ProposalsPageWrapper() {
  return (
    <Suspense
      fallback={
        <Card>
          <CardContent className="p-6">
            <div className="animate-pulse space-y-3">
              <div className="h-4 w-48 rounded bg-slate-200" />
              <div className="h-3 w-80 rounded bg-slate-200" />
              <div className="h-3 w-64 rounded bg-slate-200" />
            </div>
          </CardContent>
        </Card>
      }
    >
      <ProposalsPage />
    </Suspense>
  );
}

export default ProposalsPageWrapper;

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import Link from "next/link";
import { formatDate, formatCurrency } from "@/lib/utils";
import { ProposalButton } from "./proposal-button";
import { EditalEditor } from "./edital-editor";
import { FieldEditor } from "./field-editor";
import { CompanySelectEditor } from "./company-select-editor";
import { Calendar, MapPin, FileText, DollarSign, ExternalLink, Clock } from "lucide-react";
import { getBidById } from "@/lib/bids-data";
import { ResumoEditalTabs } from "./resumo-edital-tabs";
import { PreviewEditalTabs } from "@/app/imports/preview-edital-tabs";
import { RelinkEditalButton } from "./relink-edital-button";
import HabilitacaoChecklist from "./habilitacao-checklist";
import { parseDocumentosFromBloco, extractDocsFromText } from "@/lib/habilitacao-utils";
import { TrackEvent } from "@/components/TrackEvent";

export const dynamic = "force-dynamic";


export default async function BidDetail({ params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const licitacao = await getBidById(id);
    if (!licitacao) return <p className="text-sm text-slate-600">Licitação não encontrada.</p>;

    const bid = licitacao.bid;
    console.log('DEBUG BID:', { licitacaoId: licitacao.id, bidId: bid?.id, bidExists: !!bid });
  const aiItems = bid?.bidItem || [];
  const clean = (s?: string | null) => typeof s === "string" ? s.replace(/\*\*/g, "").trim() : s;
  const asText = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : null;
  
  // Função para extrair apenas o objetivo limpo (primeira sentença antes dos separadores)
  const extractObjetivo = (text: string | null | undefined): string | null => {
    if (!text) return null;
    const cleaned = clean(text);
    if (!cleaned) return null;
    
    // Pegar apenas até "---" ou "I. RESUMO" ou ". Valor Estimado"
    const match = cleaned.match(/^([^.]+\.)(?=\s*(---|Valor Estimado|I\. RESUMO))/);
    if (match) return match[1].trim();
    
    // Se não tiver separadores, pegar primeira sentença
    const firstSentence = cleaned.split(/\.\s+/)[0] + '.';
    return firstSentence.length < 300 ? firstSentence : cleaned.substring(0, 200) + '...';
  };
  
  const temConteudo = !!(licitacao.parecerCompleto || licitacao.resumoExecutivo || licitacao.bloco1_identificacao || licitacao.bloco2_objeto || licitacao.dadosEstruturados);
  const cabecalho = licitacao.cabecalho && typeof licitacao.cabecalho === "object" ? licitacao.cabecalho as any : null;
  const dadosEstruturados = licitacao.dadosEstruturados && typeof licitacao.dadosEstruturados === "object" ? licitacao.dadosEstruturados as any : null;
  const analise = dadosEstruturados?.analise?.resumoExecutivo || {};
  const empresaParticipante = bid?.company?.name || licitacao.importJob?.company?.name || null;

  // Extrair documentos de habilitação para o checklist
  const docsFromBloco4 = parseDocumentosFromBloco(dadosEstruturados?.bloco_4_habilitacao);
  const docsFromBloco3 = parseDocumentosFromBloco(dadosEstruturados?.bloco3_habilitacao_juridica);
  const docsFromText = extractDocsFromText(licitacao.bloco3_habilitacao_juridica);
  const documentosHabilitacao = docsFromBloco4.length > 0
    ? docsFromBloco4
    : docsFromBloco3.length > 0
    ? docsFromBloco3
    : docsFromText;

  const extractFromResumo = (resumo?: string | null, label?: string) => {
    if (!resumo || !label) return null;
    const re = new RegExp(label + ":\\s*([^\n]*)", "i");
    const m = resumo.match(re);
    return m && m[1] ? m[1].trim() : null;
  };

  const formatDateValue = (value?: string | Date | null) => {
    if (!value) return "—";
    const d = typeof value === "string" ? new Date(value) : value;
    if (Number.isNaN(d.getTime())) return String(value);
    return formatDate(d);
  };

  const objetivo =
    extractObjetivo(bid?.description) ||
    extractObjetivo(licitacao.bloco2_objeto) ||
    extractObjetivo(dadosEstruturados?.objeto) ||
    extractObjetivo(cabecalho?.objeto) ||
    licitacao.orgao;

  const modalidadeValue =
    cabecalho?.modalidade ||
    dadosEstruturados?.cabecalho?.modalidade ||
    analise?.modalidade ||
    extractFromResumo(licitacao.resumoCompleto, "Modalidade(?:\\s+de\\s+Licita(?:ç|c)[aã]o)?") ||
    "";

  const descricaoValue = bid?.description || licitacao.bloco2_objeto || "";
  
  // Extrair apenas valor numérico do valorEstimado
  const rawValor = analise.valorEstimadoTotal || dadosEstruturados?.valorEstimadoTotal;
  const valorEstimadoFallback =
    rawValor ||
    dadosEstruturados?.cabecalho?.valorEstimado ||
    cabecalho?.valorEstimado ||
    extractFromResumo(licitacao.resumoCompleto, "Valor\\s+Estimado(?:\\s+Total)?") ||
    null;
  const valorEstimado = valorEstimadoFallback
    ? String(valorEstimadoFallback).match(/R\$\s*[\d,.]+/)?.[0] || String(valorEstimadoFallback)
    : null;
  const dataPublicacaoDisplay =
    bid?.openDate ||
    dadosEstruturados?.dataPublicacao ||
    dadosEstruturados?.cabecalho?.dataPublicacao ||
    cabecalho?.dataPublicacao ||
    extractFromResumo(licitacao.resumoCompleto, "Data\\s+de\\s+Publica(?:ç|c)ão") ||
    extractFromResumo(licitacao.resumoCompleto, "Data\\s+de\\s+Publicacao") ||
    null;
  const portalEletronico = cabecalho?.portalEletronico || analise.portalEletronico;
  const dataSessaoPublica =
    bid?.closeDate ||
    analise.dataHoraSessao ||
    dadosEstruturados?.dataEncerramento ||
    dadosEstruturados?.cabecalho?.dataHorarioSessao ||
    cabecalho?.dataHorarioSessao ||
    extractFromResumo(licitacao.resumoCompleto, "Data\\/Hora\\s+Sessão\\s+Pública") ||
    extractFromResumo(licitacao.resumoCompleto, "Data\\s*\\/\\s*Hora\\s+Sessão\\s+Pública") ||
    extractFromResumo(licitacao.resumoCompleto, "Data\\/Hora\\s+Sessao\\s+Publica") ||
    extractFromResumo(licitacao.resumoCompleto, "Data\\s*\\/\\s*Hora\\s+Sessao\\s+Publica") ||
    null;

  return (
    <div className="space-y-6">
      <TrackEvent event="app:bid_view" data={{ kind: "bid_detail", id: licitacao.id, orgao: licitacao.orgao }} />
      {!bid && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700 text-sm">
          ⚠️ Nenhum Bid criado para esta Licitação. Recarregue a página ou tente novamente.
        </div>
      )}
      {!temConteudo && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-amber-800">⚠️ Dados do edital não vinculados</p>
            <p className="text-xs text-amber-700 mt-0.5">Este edital foi importado mas a análise não foi associada a esta licitação. Clique em "Re-vincular Edital" para corrigir automaticamente.</p>
          </div>
          <RelinkEditalButton licitacaoId={licitacao.id} />
        </div>
      )}
      {/* Hero Section - Informações Principais */}
      <Card className="border-l-4 border-l-blue-600">
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-3 mb-2 text-xs">
                <div className="flex items-center gap-1">
                  <span className="font-semibold text-slate-600">Modalidade:</span>
                  <FieldEditor
                    licitacaoId={licitacao.id}
                    field="modalidade"
                    initialValue={modalidadeValue}
                    textClassName="text-xs font-semibold text-slate-900"
                    inputClassName="w-44"
                    placeholder="Ex.: Pregão Eletrônico"
                  />
                </div>
                <div className="flex items-center gap-1">
                  <span className="font-semibold text-slate-600">Edital:</span>
                  <EditalEditor
                    licitacaoId={licitacao.id}
                    initialValue={cabecalho?.numeroEdital || licitacao.numeroEdital || dadosEstruturados?.cabecalho?.numeroEdital || ""}
                    variant="badge"
                  />
                </div>
              </div>
              <div className="mb-2 flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-600">Empresa:</span>
                <CompanySelectEditor
                  licitacaoId={licitacao.id}
                  initialValue={empresaParticipante || ""}
                />
              </div>
              <CardTitle className="text-2xl font-bold text-slate-900 mb-3">
                <span className="text-[14px] leading-tight">{objetivo}</span>
              </CardTitle>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-600 shrink-0">Descrição:</span>
                <FieldEditor
                  licitacaoId={licitacao.id}
                  field="descricao"
                  initialValue={descricaoValue}
                  textClassName="text-xs text-slate-600"
                  inputClassName="w-full max-w-[28rem]"
                  placeholder="Descrição"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                <MapPin className="w-4 h-4 shrink-0" />
                <span className="text-xs font-semibold text-slate-600">Órgão:</span>
                <FieldEditor
                  licitacaoId={licitacao.id}
                  field="orgao"
                  initialValue={licitacao.orgao || bid?.orgao || ""}
                  textClassName="font-medium"
                  inputClassName="w-full max-w-80"
                  placeholder="Órgão"
                />
              </div>
            </div>
            <div className="flex flex-col gap-2">
              {(licitacao as any).salaDisputaUrl && (
                <a
                  href={(licitacao as any).salaDisputaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  title="Abrir a sala de disputa no portal de origem"
                >
                  {(licitacao as any).salaDisputaUrl.includes("pncp.gov.br") ? "🌐 Ver no PNCP" : "🏛️ Sala de disputa"}
                </a>
              )}
              <ProposalButton 
                bidId={licitacao.id} 
                bidOrgao={licitacao.orgao || ''} 
                proposalExists={!!(bid?.proposal && bid.proposal.length > 0)}
                proposalId={bid?.proposal?.[0]?.id}
              />
              <div className="flex gap-2">
                <a
                  href={`/api/bids/${licitacao.id}/export`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  title="Baixar planilha Excel da proposta no padrão de importação do portal (LOTE · CÓDIGO · DESCRIÇÃO · QTD · VALOR ORÇADO · VALOR UNITÁRIO · MARCA · MODELO)"
                >
                  ⬇ Planilha Excel
                </a>
                <Link
                  href={`/bids/${licitacao.id}/parecer`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  title="Abrir parecer formatado para imprimir/salvar em PDF"
                >
                  🖨️ Parecer PDF
                </Link>
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="flex items-start gap-3 p-3 bg-blue-50 rounded-lg">
              <DollarSign className="w-5 h-5 text-blue-600 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs text-slate-600 font-medium">Valor Estimado</p>
                <p className="text-lg font-bold text-slate-900">{valorEstimado || "Não informado"}</p>
              </div>
            </div>
            <div className="flex items-start gap-3 p-3 bg-green-50 rounded-lg">
              <Calendar className="w-5 h-5 text-green-600 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs text-slate-600 font-medium">Data de Publicação</p>
                <FieldEditor
                  licitacaoId={licitacao.id}
                  field="dataPublicacao"
                  initialValue={dataPublicacaoDisplay ? formatDateValue(dataPublicacaoDisplay) : formatDate(licitacao.createdAt)}
                  textClassName="text-sm font-semibold text-slate-900"
                  placeholder="dd/mm/aaaa"
                />
              </div>
            </div>
            <div className="flex items-start gap-3 p-3 bg-orange-50 rounded-lg">
              <Clock className="w-5 h-5 text-orange-600 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs text-slate-600 font-medium">Sessão Pública</p>
                <FieldEditor
                  licitacaoId={licitacao.id}
                  field="dataSessaoPublica"
                  initialValue={dataSessaoPublica ? formatDateValue(dataSessaoPublica) : ""}
                  textClassName="text-sm font-semibold text-slate-900"
                  placeholder="dd/mm/aaaa hh:mm"
                />
              </div>
            </div>
            <div className="flex items-start gap-3 p-3 bg-purple-50 rounded-lg">
              <FileText className="w-5 h-5 text-purple-600 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs text-slate-600 font-medium">Processo</p>
                <FieldEditor
                  licitacaoId={licitacao.id}
                  field="numeroProcesso"
                  initialValue={licitacao.numeroProcesso || ""}
                  textClassName="text-sm font-semibold text-slate-900"
                />
              </div>
            </div>
              <div className="flex items-start gap-3 p-3 bg-slate-50 rounded-lg">
              <FileText className="w-5 h-5 text-slate-600 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs text-slate-600 font-medium">Número do Edital</p>
                  <EditalEditor
                    licitacaoId={licitacao.id}
                    initialValue={cabecalho?.numeroEdital || licitacao.numeroEdital || dadosEstruturados?.cabecalho?.numeroEdital || ""}
                    textClassName="text-sm font-semibold text-slate-900"
                  />
              </div>
            </div>
          </div>
          {portalEletronico && (
            <div className="mt-4 p-3 bg-slate-50 rounded-lg flex flex-wrap items-center gap-2">
              <ExternalLink className="w-4 h-4 text-slate-600 shrink-0" />
              <span className="text-xs text-slate-600 font-medium">Portal:</span>
              <a href={`https://${portalEletronico}`} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 hover:underline font-medium">
                {portalEletronico}
              </a>
            </div>
          )}
        </CardContent>
      </Card>

      {/* CHECKLIST DE HABILITAÇÃO */}
      {(documentosHabilitacao.length > 0 || licitacao.checklistHabilitacao) && (
        <HabilitacaoChecklist
          licitacaoId={licitacao.id}
          initialChecklist={licitacao.checklistHabilitacao as any}
          documentosExtraidos={documentosHabilitacao}
        />
      )}

      {/* RESUMO EDITAL EM ABAS */}
      {(licitacao.resumoCompleto ||
        licitacao.resumoExecutivo ||
        licitacao.pontosCriticos ||
        licitacao.estruturaProposta ||
        licitacao.documentosHabilitacao ||
        licitacao.analiseJuridica ||
        licitacao.estrategiaRecomendada ||
        licitacao.bloco1_identificacao ||
        licitacao.bloco2_objeto ||
        licitacao.bloco3_habilitacao_juridica ||
        licitacao.bloco4_qualificacao_economica ||
        licitacao.bloco5_qualificacao_tecnica ||
        licitacao.bloco6_sancoes ||
        licitacao.bloco7_pagamento ||
        licitacao.bloco8_alertas ||
        dadosEstruturados?.analise?.parecer_tecnico ||
        dadosEstruturados?.bloco_1_resumo_executivo ||
        dadosEstruturados?.bloco_2_pontos_criticos ||
        dadosEstruturados?.bloco_3_estruturacao_proposta ||
        dadosEstruturados?.bloco_4_habilitacao ||
        dadosEstruturados?.bloco_5_checklist_participacao ||
        dadosEstruturados?.bloco_6_analise_juridica_estrategica ||
        dadosEstruturados?.bloco_7_sugestoes_taticas ||
        dadosEstruturados?.bloco_8_itens_licitados_destaque ||
        (bid?.bidItem && bid.bidItem.length > 0)) && (
        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="text-base flex items-center gap-2">
              📋 Análise do Edital
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-3">
            {/* Usar PreviewEditalTabs para qualquer dado estruturado (novo ou antigo formato) */}
            {dadosEstruturados ? (
              <PreviewEditalTabs
                summary={licitacao.resumoCompleto || ""}
                extractedData={dadosEstruturados}
                liveItems={bid?.bidItem?.map(item => ({
                  numero: String(item.id),
                  descricaoTecnica: item.description,
                  description: item.description,
                  quantidade: item.quantity,
                  quantity: item.quantity,
                  unidade: item.unit ?? undefined,
                  unit: item.unit ?? undefined,
                  valorUnitarioEstimado: item.referencePrice != null ? `R$ ${item.referencePrice.toFixed(2).replace(".", ",")}` : undefined,
                }))}
              />
            ) : (
              <ResumoEditalTabs
                resumoExecutivo={licitacao.resumoExecutivo}
                pontosCriticos={licitacao.pontosCriticos}
                estruturaProposta={licitacao.estruturaProposta}
                documentosHabilitacao={licitacao.documentosHabilitacao}
                analiseJuridica={licitacao.analiseJuridica}
                bloco6_sancoes={licitacao.bloco6_sancoes}
                bloco7_pagamento={licitacao.bloco7_pagamento}
                estrategiaRecomendada={licitacao.estrategiaRecomendada}
                cronograma={licitacao.cronograma}
                bloco1_identificacao={licitacao.bloco1_identificacao}
                bloco2_objeto={licitacao.bloco2_objeto}
                bloco3_habilitacao_juridica={licitacao.bloco3_habilitacao_juridica}
                bloco4_qualificacao_economica={licitacao.bloco4_qualificacao_economica}
                bloco5_qualificacao_tecnica={licitacao.bloco5_qualificacao_tecnica}
                bloco8_alertas={licitacao.bloco8_alertas}
                resumoCompleto={licitacao.resumoCompleto}
                bidItems={bid?.bidItem || []}
              />
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
  } catch (error: any) {
    console.error('ERRO RENDER BID:', error);
    return (
      <div className="p-6">
        <h1 className="text-lg font-bold text-red-600 mb-2">Erro ao carregar licitação</h1>
        <p className="text-sm text-slate-600">{error?.message || 'Erro desconhecido'}</p>
        <pre className="mt-4 p-3 bg-slate-100 rounded text-xs overflow-auto">{error?.stack || ''}</pre>
      </div>
    );
  }
}

"use client";

import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  FileText,
  AlertTriangle,
  ShieldCheck,
  DollarSign,
  Package,
  BookOpen,
  Target,
  Wrench,
  Ban,
  CreditCard,
  Building,
} from "lucide-react";
import { formatCurrency } from "@/lib/utils";

interface BidItem {
  id: string;
  description: string;
  quantity: number;
  unit: string | null;
  referencePrice: number | null;
}

interface ResumoEditalTabsProps {
  resumoExecutivo?: string | null;
  pontosCriticos?: string | null;
  estruturaProposta?: string | null;
  documentosHabilitacao?: string | null;
  analiseJuridica?: string | null;
  bloco6_sancoes?: string | null;
  bloco7_pagamento?: string | null;
  estrategiaRecomendada?: string | null;
  cronograma?: string | null;
  bloco1_identificacao?: string | null;
  bloco2_objeto?: string | null;
  bloco3_habilitacao_juridica?: string | null;
  bloco4_qualificacao_economica?: string | null;
  bloco5_qualificacao_tecnica?: string | null;
  bloco8_alertas?: string | null;
  resumoCompleto?: string | null;
  bidItems?: BidItem[];
}

function labelFor(key: string): string {
  const map: Record<string, string> = {
    modalidade: "Modalidade",
    numeroCompleto: "Número",
    orgao: "Órgão",
    objeto: "Objeto",
    valorEstimadoTotal: "Valor Estimado Total",
    criterioJulgamento: "Critério de Julgamento",
    modoDisputa: "Modo de Disputa",
    exclusividadeMEEPP: "Exclusividade ME/EPP/MEI",
    portalEletronico: "Portal Eletrônico",
    dataHoraSessao: "Data/Hora da Sessão",
    regimeExecucao: "Regime de Execução",
    legislacao: "Legislação",
    certidaoFalencia: "Certidão Negativa de Falência",
    balancoPatrimonial: "Balanço Patrimonial",
    indicesFinanceiros: "Índices Financeiros (LG/SG/LC)",
    patrimonioLiquido: "Patrimônio Líquido Mínimo",
    regrasIndicesBaixos: "Regras para Índices < 1,0",
    atestadoCapacidade: "Atestado de Capacidade Técnica",
    experienciaPrevia: "Experiência Prévia",
    objetoSimilar: "Objeto Similar",
    requisitosEspecificos: "Requisitos Específicos",
    multas: "Multas",
    impedimentoLicitar: "Impedimento de Licitar",
    prazoEntrega: "Prazo de Entrega",
    prazoPagamento: "Prazo de Pagamento",
    documentacaoNecessaria: "Documentação para Pagamento",
    retencoesTributarias: "Retenções Tributárias",
    reajuste: "Reajuste",
    pontosRisco: "Pontos de Risco",
    documentosJuridicos: "Documentos Jurídicos",
    documentosFiscais: "Documentos Fiscais",
    observacoes: "Observações",
    instrucoes: "Instruções",
    descricaoLiteral: "Descrição Literal",
    obrigatoriedadesTecnicas: "Obrigatoriedades Técnicas",
    padronizacaoMarcas: "Padronização / Marcas",
    exemploItens: "Exemplos de Itens",
    tabelaCompleta: "Tabela de Prazos",
    notasEstrategicas: "Notas Estratégicas",
    checklistParticipacao: "Checklist de Participação",
    cotasMEEPP: "Cotas ME/EPP",
    garantiaProdutos: "Garantia dos Produtos",
    prazosChave: "Prazos-Chave",
    desclassificacaoImediata: "Motivos de Desclassificação Imediata",
    clausulasAbusivas: "Cláusulas Abusivas / Questionáveis",
    exigenciasOcultas: "Exigências Ocultas",
    estrategiasMEEPP: "Estratégias ME/EPP",
    assinaturasDigitais: "Assinaturas Digitais",
    amostras: "Amostras / Prospectos",
    risco: "Risco",
    descricaoLiteralRisco: "Citação literal",
    pagina: "Página",
    recebimentoProvisorio: "Recebimento Provisório",
    recebimentoDefinitivo: "Recebimento Definitivo",
    declaracaoInidoneidade: "Declaração de Inidoneidade",
    causasEspecificas: "Causas Específicas",
    procedimentos: "Procedimentos",
    formalidades: "Formalidades",
    cotacaoMEEPP: "Cotação ME/EPP",
    outrosRequisitos: "Outros Requisitos",
    garantiaMinima: "Garantia Mínima",
    tecnicasEspecificas: "Técnicas Específicas",
    microEmpresa: "Micro Empresa",
    pequenaEmpresa: "Pequena Empresa",
    meEpp: "ME/EPP",
    licitacao: "Licitação",
    edital: "Edital",
    processo: "Processo",
    contratante: "Contratante",
    dataAbertura: "Data de Abertura",
    local: "Local",
    endereco: "Endereço",
    telefone: "Telefone",
    email: "E-mail",
    fax: "Fax",
    site: "Site",
    uf: "UF",
    municipio: "Município",
    cnpj: "CNPJ",
    razaoSocial: "Razão Social",
    nomeFantasia: "Nome Fantasia",
    responsavel: "Responsável",
    cargo: "Cargo",
    data: "Data",
    hora: "Hora",
    localSessao: "Local da Sessão",
    prazoValidade: "Prazo de Validade",
    vigencia: "Vigência",
    prazoExecucao: "Prazo de Execução",
    garantia: "Garantia",
    sinal: "Sinal",
    parcelas: "Parcelas",
    prazoEntregaDias: "Prazo de Entrega (dias)",
    formaPagamento: "Forma de Pagamento",
    condicoesPagamento: "Condições de Pagamento",
    desconto: "Desconto",
    juros: "Juros",
    multa: "Multa",
    correio: "Correio",
    transporte: "Transporte",
    embalagem: "Embalagem",
    markUp: "Mark-up",
    lucro: "Lucro",
    impostos: "Impostos",
    taxas: "Taxas",
    custos: "Custos",
    despesas: "Despesas",
    investimentos: "Investimentos",
    capitalGiro: "Capital de Giro",
    financiamento: "Financiamento",
    fonteRecursos: "Fonte de Recursos",
    orcamento: "Orçamento",
    dotacao: "Dotação",
    exercicio: "Exercício",
    programa: "Programa",
    acao: "Ação",
    subTitulo: "Subtítulo",
    projeto: "Projeto",
    atividade: "Atividade",
    meta: "Meta",
    indicador: "Indicador",
    unidadeMedida: "Unidade de Medida",
    quantidade: "Quantidade",
    valorUnitario: "Valor Unitário",
    valorTotal: "Valor Total",
    valorGlobal: "Valor Global",
    valorMaximo: "Valor Máximo",
    valorMinimo: "Valor Mínimo",
    valorEstimado: "Valor Estimado",
    valorReferencia: "Valor de Referência",
    precoUnitario: "Preço Unitário",
    precoTotal: "Preço Total",
    custoUnitario: "Custo Unitário",
    custoTotal: "Custo Total",
    despesaUnitaria: "Despesa Unitária",
    despesaTotal: "Despesa Total",
    receitaUnitaria: "Receita Unitária",
    receitaTotal: "Receita Total",
    margemContribuicao: "Margem de Contribuição",
    pontoEquilibrio: "Ponto de Equilíbrio",
    lucratividade: "Lucratividade",
    rentabilidade: "Rentabilidade",
    roi: "ROI",
    payback: "Payback",
    npv: "VPL",
    irr: "TIR",
    tir: "TIR",
    custoOportunidade: "Custo de Oportunidade",
    valorPresenteLiquido: "Valor Presente Líquido",
    taxaDesconto: "Taxa de Desconto",
    taxaRetorno: "Taxa de Retorno",
    periodoRecuperacao: "Período de Recuperação",
    depreciacao: "Depreciação",
    amortizacao: "Amortização",
    exaustao: "Exaustão",
    provisoes: "Provisões",
    reservas: "Reservas",
    reavaliacao: "Reavaliação",
    ajuste: "Ajuste",
    correcao: "Correção",
    atualizacao: "Atualização",
    reclassificacao: "Reclassificação",
    consolidacao: "Consolidação",
    conversao: "Conversão",
    traducao: "Tradução",
    hedge: "Hedge",
    derivativos: "Derivativos",
    swap: "Swap",
    forward: "Forward",
    futuro: "Futuro",
    opcao: "Opção",
    operacoesEspeciais: "Operações Especiais",
    dayTrade: "Day Trade",
    swingTrade: "Swing Trade",
    buyAndHold: "Buy and Hold",
    valueInvesting: "Value Investing",
    growthInvesting: "Growth Investing",
    dividendInvesting: "Dividend Investing",
    indexInvesting: "Index Investing",
    etfInvesting: "ETF Investing",
    reitInvesting: "REIT Investing",
    cryptoInvesting: "Crypto Investing",
    forexTrading: "Forex Trading",
    commodityTrading: "Commodity Trading",
    futuresTrading: "Futures Trading",
    optionsTrading: "Options Trading",
    spreadTrading: "Spread Trading",
    arbitrage: "Arbitragem",
    statisticalArbitrage: "Arbitragem Estatística",
    mergerArbitrage: "Arbitragem de Fusões",
    convertibleArbitrage: "Arbitragem Conversível",
    fixedIncomeArbitrage: "Arbitragem de Renda Fixa",
    eventDriven: "Event Driven",
    distressedInvesting: "Distressed Investing",
    activistInvesting: "Activist Investing",
    quantInvesting: "Quant Investing",
    algorithmicTrading: "Algorithmic Trading",
    highFrequencyTrading: "High Frequency Trading",
    lowLatencyTrading: "Low Latency Trading",
    marketMaking: "Market Making",
    proprietaryTrading: "Proprietary Trading",
    brokerDealer: "Broker-Dealer",
    investmentBanking: "Investment Banking",
    assetManagement: "Asset Management",
    wealthManagement: "Wealth Management",
    privateBanking: "Private Banking",
    retailBanking: "Retail Banking",
    commercialBanking: "Commercial Banking",
    corporateBanking: "Corporate Banking",
    investmentManagement: "Investment Management",
    fundManagement: "Fund Management",
    portfolioManagement: "Portfolio Management",
    riskManagement: "Risk Management",
    compliance: "Compliance",
    regulatory: "Regulatório",
    governance: "Governança",
    audit: "Auditoria",
    internalAudit: "Auditoria Interna",
    externalAudit: "Auditoria Externa",
    financialAudit: "Auditoria Financeira",
    operationalAudit: "Auditoria Operacional",
    itAudit: "Auditoria de TI",
    forensicAudit: "Auditoria Forense",
    taxAudit: "Auditoria Tributária",
    environmentalAudit: "Auditoria Ambiental",
    socialAudit: "Auditoria Social",
    sustainabilityAudit: "Auditoria de Sustentabilidade",
    qualityAudit: "Auditoria de Qualidade",
    safetyAudit: "Auditoria de Segurança",
    securityAudit: "Auditoria de Segurança",
    dueDiligence: "Due Diligence",
    kyc: "KYC",
    aml: "AML",
    cft: "CFT",
    fatca: "FATCA",
    crs: "CRS",
    beps: "BEPS",
    oecd: "OECD",
    imf: "IMF",
    worldBank: "World Bank",
    bis: "BIS",
    fsb: "FSB",
    iasb: "IASB",
    fasb: "FASB",
    sec: "SEC",
    cftc: "CFTC",
    finra: "FINRA",
    fdic: "FDIC",
    occ: "OCC",
    nCua: "NCUA",
    frb: "FRB",
    nyFed: "NY Fed",
    boe: "BoE",
    ecb: "ECB",
    boj: "BoJ",
    pboc: "PBOC",
    rbi: "RBI",
    cbr: "CBR",
    brc: "BRC",
    sfc: "SFC",
    mas: "MAS",
    hkma: "HKMA",
    apra: "APRA",
    rba: "RBA",
    rbnz: "RBNZ",
    bcb: "BCB",
    bcm: "BCM",
    bcrp: "BCRP",
    bcrd: "BCRD",
    bceao: "BCEAO",
    bec: "BEC",
    beca: "BECA",
    becc: "BECC",
    bece: "BECE",
    becg: "BECG",
    bech: "BECH",
    beci: "BECI",
    becj: "BECJ",
    beck: "BECK",
    becl: "BECL",
    becm: "BECM",
    becn: "BECN",
    beco: "BECO",
    becp: "BECP",
    becq: "BECQ",
    becr: "BECR",
    becs: "BECS",
    bect: "BECT",
    becu: "BECU",
    becv: "BECV",
    becw: "BECW",
    becx: "BECX",
    becy: "BECY",
    becz: "BECZ",
  };
  return map[key] ?? key.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase());
}

function tryFormatJson(input: any): string {
  // Se já for string, tenta parsear JSON
  if (typeof input === "string") {
    try {
      const parsed = JSON.parse(input);
      if (typeof parsed === "object" && parsed !== null) {
        input = parsed;
      } else {
        return input;
      }
    } catch {
      return input;
    }
  }
  
  // Se for null/undefined/ou tipo primitivo, retorna como string
  if (input === null || input === undefined || typeof input !== "object") {
    return String(input ?? "");
  }
  
  // Se for array
  if (Array.isArray(input)) {
    return input
      .filter(Boolean)
      .map((item, i) => {
        if (typeof item === "string") return `${i + 1}. ${item}`;
        if (typeof item === "object") {
          return Object.entries(item)
            .map(([k, v]) => `${labelFor(k)}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
            .join("\n");
        }
        return `${i + 1}. ${String(item)}`;
      })
      .join("\n\n");
  }
  
  // Se for objeto
  return Object.entries(input)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => {
      if (typeof v === "string") return `${labelFor(k)}: ${v}`;
      if (Array.isArray(v)) {
        const items = v
          .filter(Boolean)
          .map((item) => (typeof item === "string" ? item : JSON.stringify(item)));
        return `${labelFor(k)}:\n${items.map((item) => `  - ${item}`).join("\n")}`;
      }
      return `${labelFor(k)}: ${JSON.stringify(v)}`;
    })
    .join("\n");
}

function BlockContent({ text }: { text: string }) {
  const formatted = tryFormatJson(text);
  const lines = formatted.replace(/\*\*/g, "").split("\n");
  return (
    <div className="max-h-[62vh] overflow-y-auto pr-1 space-y-1">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-2" />;
        // Cabeçalho com ###
        if (/^#{1,3}\s/.test(trimmed)) {
          return (
            <p key={i} className="text-xs font-bold text-slate-800 uppercase tracking-wide mt-3 mb-0.5 border-b border-slate-200 pb-0.5">
              {trimmed.replace(/^#{1,3}\s*/, "")}
            </p>
          );
        }
        // Linha estilo "CAMPO: valor"
        const kv = trimmed.match(/^([^:]{3,50}):\s+(.+)$/);
        if (kv && !trimmed.startsWith("-") && !trimmed.startsWith("•")) {
          return (
            <div key={i} className="flex gap-1.5 text-sm leading-snug">
              <span className="font-semibold text-slate-600 shrink-0 min-w-[120px]">{kv[1]}:</span>
              <span className="text-slate-800">{kv[2]}</span>
            </div>
          );
        }
        // Bullet / lista
        if (/^[-•*►→]\s/.test(trimmed)) {
          return (
            <div key={i} className="flex gap-2 text-sm leading-snug pl-1">
              <span className="text-blue-500 mt-0.5 shrink-0">•</span>
              <span className="text-slate-700">{trimmed.replace(/^[-•*►→]\s*/, "")}</span>
            </div>
          );
        }
        // Numerado
        if (/^\d+[.)]\s/.test(trimmed)) {
          return (
            <div key={i} className="flex gap-2 text-sm leading-snug pl-1">
              <span className="text-slate-400 shrink-0 tabular-nums">{trimmed.match(/^(\d+[.)])/)?.[1]}</span>
              <span className="text-slate-700">{trimmed.replace(/^\d+[.)]\s*/, "")}</span>
            </div>
          );
        }
        // Linha de seção (curta, termina em ":")
        if (trimmed.endsWith(":") && trimmed.length < 80) {
          return (
            <p key={i} className="text-xs font-semibold text-slate-500 uppercase tracking-wide mt-3 mb-0.5">
              {trimmed.replace(/:$/, "")}
            </p>
          );
        }
        // Parágrafo normal
        return (
          <p key={i} className="text-sm text-slate-700 leading-relaxed">
            {trimmed}
          </p>
        );
      })}
    </div>
  );
}

function EmptyState({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-slate-400">
      <FileText className="w-10 h-10 mb-3 opacity-30" />
      <p className="text-sm">Nenhum dado de {label} disponível para este edital.</p>
    </div>
  );
}

export function ResumoEditalTabs({
  resumoExecutivo,
  pontosCriticos,
  estruturaProposta,
  documentosHabilitacao,
  analiseJuridica,
  bloco6_sancoes,
  bloco7_pagamento,
  estrategiaRecomendada,
  cronograma,
  bloco1_identificacao,
  bloco2_objeto,
  bloco3_habilitacao_juridica,
  bloco4_qualificacao_economica,
  bloco5_qualificacao_tecnica,
  bloco8_alertas,
  resumoCompleto,
  bidItems = [],
}: ResumoEditalTabsProps) {
  const hasItems = bidItems.length > 0;

  // Cada aba mapeia para o melhor conteúdo disponível
  const tabDefs = [
    {
      value: "resumo",
      label: "Resumo",
      icon: <FileText className="w-3.5 h-3.5" />,
      content: resumoExecutivo || bloco1_identificacao,
    },
    {
      value: "objeto",
      label: "Objeto",
      icon: <Target className="w-3.5 h-3.5" />,
      content: bloco2_objeto || estruturaProposta,
    },
    {
      value: "pontos",
      label: "Alertas",
      icon: <AlertTriangle className="w-3.5 h-3.5" />,
      content: pontosCriticos || bloco8_alertas,
    },
    {
      value: "hab_juridica",
      label: "Hab. Jurídica",
      icon: <Building className="w-3.5 h-3.5" />,
      content: bloco3_habilitacao_juridica,
    },
    {
      value: "hab_economica",
      label: "Qualif. Econômica",
      icon: <DollarSign className="w-3.5 h-3.5" />,
      content: bloco4_qualificacao_economica,
    },
    {
      value: "hab_tecnica",
      label: "Qualif. Técnica",
      icon: <Wrench className="w-3.5 h-3.5" />,
      content: bloco5_qualificacao_tecnica,
    },
    {
      value: "sancoes",
      label: "Sanções",
      icon: <Ban className="w-3.5 h-3.5" />,
      content: bloco6_sancoes || analiseJuridica,
    },
    {
      value: "pagamento",
      label: "Pagamento",
      icon: <CreditCard className="w-3.5 h-3.5" />,
      content: bloco7_pagamento,
    },
    {
      value: "estrategia",
      label: "Estratégia",
      icon: <ShieldCheck className="w-3.5 h-3.5" />,
      content: estrategiaRecomendada || cronograma || documentosHabilitacao,
    },
    {
      value: "itens",
      label: `Itens (${bidItems.length})`,
      icon: <Package className="w-3.5 h-3.5" />,
      content: hasItems ? "__items__" : null,
    },
    {
      value: "parecer",
      label: "Parecer",
      icon: <BookOpen className="w-3.5 h-3.5" />,
      content: resumoCompleto,
    },
  ].filter((t) => !!t.content);

  if (tabDefs.length === 0) return null;

  const defaultTab = tabDefs[0].value;

  return (
    <Tabs defaultValue={defaultTab}>
      <TabsList>
        {tabDefs.map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value}>
            {tab.icon}
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList>

      {tabDefs.map((tab) => (
        <TabsContent key={tab.value} value={tab.value}>
          {tab.value === "itens" ? (
            <ItensTable items={bidItems} />
          ) : tab.content ? (
            <BlockContent text={tab.content} />
          ) : (
            <EmptyState label={tab.label} />
          )}
        </TabsContent>
      ))}
    </Tabs>
  );
}

function ItensTable({ items }: { items: BidItem[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 border-b border-slate-200">
          <tr>
            <th className="text-left px-3 py-2.5 font-semibold text-slate-700 w-8">#</th>
            <th className="text-left px-3 py-2.5 font-semibold text-slate-700">Descrição</th>
            <th className="text-right px-3 py-2.5 font-semibold text-slate-700 w-20">Qtd</th>
            <th className="text-left px-3 py-2.5 font-semibold text-slate-700 w-16">Un.</th>
            <th className="text-right px-3 py-2.5 font-semibold text-slate-700 w-32">V. Referência</th>
            <th className="text-right px-3 py-2.5 font-semibold text-slate-700 w-36">Total Est.</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, i) => {
            const total =
              item.referencePrice != null ? item.referencePrice * item.quantity : null;
            return (
              <tr key={item.id} className={i % 2 === 0 ? "bg-white" : "bg-slate-50/60"}>
                <td className="px-3 py-2 text-slate-400 text-xs">{i + 1}</td>
                <td className="px-3 py-2 text-slate-700 leading-snug">{item.description}</td>
                <td className="px-3 py-2 text-right text-slate-700 font-medium tabular-nums">{item.quantity}</td>
                <td className="px-3 py-2 text-slate-500 uppercase text-xs">{item.unit || "—"}</td>
                <td className="px-3 py-2 text-right text-slate-700 tabular-nums">
                  {item.referencePrice != null ? formatCurrency(item.referencePrice) : "—"}
                </td>
                <td className="px-3 py-2 text-right font-semibold text-slate-900 tabular-nums">
                  {total != null ? formatCurrency(total) : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
        {items.length > 1 && (
          <tfoot className="border-t border-slate-200 bg-slate-50">
            <tr>
              <td colSpan={5} className="px-3 py-2.5 text-right font-semibold text-slate-700 text-sm">
                Total estimado:
              </td>
              <td className="px-3 py-2.5 text-right font-bold text-blue-700 tabular-nums">
                {formatCurrency(
                  items.reduce((acc, item) => {
                    if (item.referencePrice == null) return acc;
                    return acc + item.referencePrice * item.quantity;
                  }, 0)
                )}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}


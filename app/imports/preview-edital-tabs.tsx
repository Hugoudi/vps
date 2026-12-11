"use client";

import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  FileText,
  AlertTriangle,
  ClipboardList,
  ShieldCheck,
  Scale,
  Target,
  Package,
  BookOpen,
  CheckSquare,
  DollarSign,
  HeartPulse,
} from "lucide-react";
import { OrgaoSaudeCard } from "@/components/orgao-saude-card";

interface ExtractedItem {
  numero?: string;
  descricao?: string;
  descricaoTecnica?: string;
  description?: string;
  quantidade?: string | number;
  quantity?: string | number;
  valorUnitario?: string;
  valorUnitarioEstimado?: string;
  valorTotal?: string;
  valorTotalEstimado?: string;
  unidade?: string;
  unit?: string;
}

interface ExtractedData {
  analise?: {
    resumoExecutivo?: Record<string, any>;
    bloco1_identificacao?: Record<string, any>;
    bloco2_objeto?: Record<string, any>;
    bloco3_habilitacao_juridica?: Record<string, any>;
    bloco4_qualificacao_economica?: Record<string, any>;
    bloco5_qualificacao_tecnica?: Record<string, any>;
    bloco6_sancoes?: Record<string, any>;
    bloco7_pagamento?: Record<string, any>;
    bloco7_proposta?: Record<string, any>;
    bloco8_alertas?: Record<string, any>;
    bloco8_itens?: Record<string, any>;
    parecer_tecnico?: {
      identificacao?: Record<string, any>;
      bloco_1_resumo_executivo?: Record<string, any>;
      bloco_2_pontos_criticos?: any[];
      bloco_3_estruturacao_proposta?: Record<string, any>;
      bloco_4_habilitacao?: {
        juridica?: any[];
        fiscal_trabalhista?: any[];
        economica?: any[];
        declaracoes?: any[];
      };
      bloco_5_checklist_participacao?: any[];
      bloco_6_analise_juridica_estrategica?: Record<string, any>;
      bloco_7_sugestoes_taticas?: Record<string, any>;
      bloco_8_itens_licitados_destaque?: any[];
    };
    [key: string]: any;
  };
  cabecalho?: Record<string, any>;
  itens?: ExtractedItem[];
}

interface PreviewEditalTabsProps {
  summary: string;
  extractedData?: ExtractedData | null;
  liveItems?: ExtractedItem[];
}

/** Serializa qualquer valor (objeto, array, string) em texto legível */
function toText(v: unknown, depth = 0): string {
  if (!v) return "";
  if (typeof v === "string") return v.replace(/\*\*/g, "").trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) {
    return v
      .filter(Boolean)
      .map((x, i) =>
        typeof x === "object" && x !== null
          ? `  ${i + 1}. ${toText(x, depth + 1)}`
          : `  - ${toText(x, depth + 1)}`
      )
      .join("\n");
  }
  if (typeof v === "object" && v !== null) {
    const entries = Object.entries(v as Record<string, unknown>).filter(
      ([, val]) => val !== null && val !== undefined && val !== "" && val !== "N/A"
    );
    if (depth === 0) {
      return entries
        .map(([k, val]) => `${labelFor(k)}: ${toText(val, depth + 1)}`)
        .join("\n");
    }
    return entries
      .map(([k, val]) => `${labelFor(k)}: ${toText(val, depth + 1)}`)
      .join(" | ");
  }
  return "";
}

/** Converte chavesCamelCase em rótulos legíveis em português */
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
    <div className="max-h-[55vh] overflow-y-auto space-y-1 pr-1 text-sm text-slate-700">
      {lines.map((line, i) => {
        const t = line.trim();
        if (!t) return <div key={i} className="h-2" />;

        // Separador tipo "── SEÇÃO ──"
        if (/^─{2,}/.test(t)) {
          return (
            <p key={i} className="text-xs font-bold text-slate-500 uppercase tracking-wide mt-3 mb-1 border-b border-slate-200 pb-1">
              {t.replace(/^─+\s*/, "").replace(/\s*─+$/, "")}
            </p>
          );
        }

        // Seção emoji ou CAPS (ex: "⚖️ ANÁLISE JURÍDICA", "DOCUMENTOS JURÍDICOS:")
        if (/^[✅⚠️🧩📑📌⚖️🧠📦🔐]/.test(t) || (/^[A-ZÁÉÍÓÚÂÊÔÃÕ\s/]{6,}[:]?$/.test(t) && t.length < 60)) {
          return (
            <p key={i} className="text-xs font-bold text-blue-700 uppercase tracking-wide mt-3 mb-1">
              {t.replace(/^[✅⚠️🧩📑📌⚖️🧠📦🔐]\s*/, "").replace(/:$/, "")}
            </p>
          );
        }

        // Bullet
        if (/^[•\-*→►]\s/.test(t)) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="text-blue-400 mt-0.5 flex-shrink-0">•</span>
              <span className="leading-snug">{t.replace(/^[•\-*→►]\s*/, "")}</span>
            </div>
          );
        }

        // Numbered item
        if (/^\d+[.)]\s/.test(t)) {
          const num = t.match(/^(\d+)[.)]/)?.[1];
          const content = t.replace(/^\d+[.)]\s*/, "");
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="flex-shrink-0 w-5 h-5 rounded-full bg-slate-100 text-slate-500 text-xs font-semibold flex items-center justify-center">{num}</span>
              <span className="leading-snug">{content}</span>
            </div>
          );
        }

        // "Key: Value" line
        const kvIdx = t.indexOf(": ");
        if (kvIdx > 0 && kvIdx < 35 && !/^[a-z]/.test(t)) {
          const key = t.slice(0, kvIdx);
          const val = t.slice(kvIdx + 2);
          return (
            <p key={i} className="leading-snug">
              <span className="font-semibold text-slate-600">{key}: </span>
              <span>{val}</span>
            </p>
          );
        }

        return <p key={i} className="leading-relaxed">{t}</p>;
      })}
    </div>
  );
}

/** Renderiza pares "Chave: Valor" como tabela visual */
function KVTable({ text }: { text: string }) {
  const formatted = tryFormatJson(text);
  const rows = formatted
    .split("\n")
    .filter((l) => l.trim())
    .map((line) => {
      const idx = line.indexOf(": ");
      if (idx === -1) return { key: "", value: line.trim(), isHeader: true };
      return { key: line.slice(0, idx).trim(), value: line.slice(idx + 2).trim(), isHeader: false };
    });

  return (
    <div className="max-h-[55vh] overflow-y-auto rounded-lg border border-slate-200">
      <table className="w-full text-sm">
        <thead className="bg-blue-50 border-b border-slate-200 sticky top-0">
          <tr>
            <th className="text-left px-4 py-2.5 font-semibold text-blue-700 w-52">Campo</th>
            <th className="text-left px-4 py-2.5 font-semibold text-blue-700">Informação</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) =>
            row.isHeader ? (
              <tr key={i}>
                <td
                  colSpan={2}
                  className="px-4 py-2 text-xs font-bold text-slate-500 uppercase tracking-wide bg-slate-100 border-t border-slate-200"
                >
                  {row.value}
                </td>
              </tr>
            ) : (
              <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-slate-50/60"}>
                <td className="px-4 py-2.5 font-medium text-slate-600 align-top border-r border-slate-100 w-52">
                  {row.key}
                </td>
                <td className="px-4 py-2.5 text-slate-800 leading-snug">{row.value}</td>
              </tr>
            )
          )}
        </tbody>
      </table>
    </div>
  );
}

function EmptyState({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-10 text-slate-400">
      <FileText className="w-8 h-8 mb-2 opacity-30" />
      <p className="text-sm">Nenhum dado de {label} disponível.</p>
    </div>
  );
}

export function PreviewEditalTabs({ summary, extractedData, liveItems = [] }: PreviewEditalTabsProps) {
  const analise = extractedData?.analise ?? {};
  const pt = analise.parecer_tecnico ?? {};
  const ptResumo = pt.bloco_1_resumo_executivo ?? {};

  // Normaliza itens de bloco_8_itens_licitados_destaque para o mesmo formato
  const ptItens: ExtractedItem[] = (() => {
    const raw = pt.bloco_8_itens_licitados_destaque;
    if (!Array.isArray(raw)) return [];
    return raw.map((x: any) => ({
      numero: String(x.item ?? ""),
      descricaoTecnica: x.descricao ?? x.description ?? "",
      quantidade: x.quantidade ?? x.quantidade_estimada ?? "",
      valorUnitario: x.valor_unitario ?? x.valorUnitario ?? "",
      valorTotal: x.valor_total ?? x.valorTotal ?? "",
      unidade: x.unidade ?? "",
    }));
  })();

  // Prioridade: extractedData.itens > liveItems (ao vivo durante extração) > ptItens (bloco 8)
  const itens: ExtractedItem[] = (extractedData?.itens?.length ?? 0) > 0
    ? extractedData!.itens!
    : liveItems.length > 0
    ? liveItems
    : ptItens;

  // ── Montar texto de cada aba ────────────────────────────────────────────────

  const resumoTexto = (() => {
    const r = analise.resumoExecutivo ?? {};
    const cab = extractedData?.cabecalho ?? {};
    const lines: string[] = [];
    const add = (label: string, v: unknown) => {
      const t = toText(v);
      if (t) lines.push(`${label}: ${t}`);
    };
    add("Modalidade",         r.modalidade         || cab.modalidade        || ptResumo.modalidade_numero);
    add("Número",            r.numeroCompleto      || cab.numeroEdital       || ptResumo.modalidade_numero);
    add("Processo",          ptResumo.processo_administrativo);
    add("Órgão",             r.orgao               || cab.orgao              || ptResumo.orgao_licitante);
    add("CNPJ do Órgão",     r.cnpj                || cab.cnpj               || ptResumo.cnpj_orgao || (analise.bloco1_identificacao as Record<string, any> | undefined)?.cnpj);
    add("Objeto",            r.objeto              || cab.objeto             || ptResumo.objeto);
    add("Valor Estimado",    r.valorEstimadoTotal  || cab.valorEstimado      || ptResumo.valor_estimado_total);
    add("Critério",          r.criterioJulgamento  || cab.criterioJulgamento || ptResumo.criterio_julgamento);
    add("Modo de Disputa",   r.modoDisputa         || ptResumo.modo_disputa);
    add("ME/EPP",            r.exclusividadeMEEPP  || ptResumo.tratamento_me_epp);
    add("Portal",            r.portalEletronico    || cab.portal             || ptResumo.portal_eletronico);
    add("Sessão Pública",    r.dataHoraSessao      || cab.dataHorarioSessao  || ptResumo.data_sessao_publica);
    add("Regime",            r.regimeExecucao);
    add("Legislação",        r.legislacao);
    if (pt.identificacao) {
      const id = pt.identificacao as Record<string, any>;
      add("Cliente",           id.cliente);
      // CNPJ do cliente/órgão: tenta várias fontes
      const cnpjCliente =
        id.cnpj ??
        id.cnpj_orgao ??
        cab.cnpj ??
        (analise.bloco1_identificacao as Record<string, any> | undefined)?.cnpj ??
        (analise.bloco1_identificacao as Record<string, any> | undefined)?.cnpj_orgao ??
        null;
      add("CNPJ do Órgão",    cnpjCliente);
      add("Assunto",           id.assunto);
      add("Data da Análise",   id.data_analise);
      add("Especialista",      id.especialista);
    }
    return lines.join("\n");
  })();

  const pontosTexto = toText(
    analise.bloco8_alertas ??
    analise.bloco8_itens ??
    (pt.bloco_2_pontos_criticos ? pt.bloco_2_pontos_criticos : null)
  );

  const propostaTexto = toText(
    analise.bloco7_pagamento ??
    analise.bloco7_proposta ??
    pt.bloco_3_estruturacao_proposta ??
    null
  );

  const habilitacaoTexto = (() => {
    const parts: string[] = [];
    const b3 = toText(analise.bloco3_habilitacao_juridica ?? null);
    const b4 = toText(analise.bloco4_qualificacao_economica ?? null);
    const b5 = toText(analise.bloco5_qualificacao_tecnica ?? null);
    if (b3) parts.push("── HABILITAÇÃO JURÍDICA ──\n" + b3);
    if (b4) parts.push("── QUALIFICAÇÃO ECONÔMICO-FINANCEIRA ──\n" + b4);
    if (b5) parts.push("── QUALIFICAÇÃO TÉCNICA ──\n" + b5);
    if (!b3 && !b4 && !b5 && pt.bloco_4_habilitacao) {
      const h = pt.bloco_4_habilitacao;
      const hj = toText(h.juridica ?? null);
      const hf = toText(h.fiscal_trabalhista ?? null);
      const he = toText(h.economica ?? null);
      const hd = toText(h.declaracoes ?? null);
      if (hj) parts.push("── HABILITAÇÃO JURÍDICA ──\n" + hj);
      if (hf) parts.push("── FISCAL / TRABALHISTA ──\n" + hf);
      if (he) parts.push("── ECONÔMICO-FINANCEIRA ──\n" + he);
      if (hd) parts.push("── DECLARAÇÕES ──\n" + hd);
    }
    return parts.join("\n\n");
  })();

  const juridicaTexto = toText(
    analise.bloco6_sancoes ??
    pt.bloco_6_analise_juridica_estrategica ??
    null
  );

  const identificacaoTexto = toText(
    analise.bloco1_identificacao ??
    (Object.keys(ptResumo).length > 0 ? ptResumo : null)
  );

  const objetoTexto = toText(analise.bloco2_objeto ?? null);

  const checklistTexto = toText(pt.bloco_5_checklist_participacao ?? null);

  const estrategiaTexto = toText(pt.bloco_7_sugestoes_taticas ?? null);

  const hasItems = itens.length > 0;

  // Extrai CNPJ do órgão licitante (campo pode aparecer em diferentes blocos)
  const cnpjOrgao = (() => {
    const b1 = analise.bloco1_identificacao ?? {};
    const cab = extractedData?.cabecalho ?? {};
    // Tenta vários campos onde o CNPJ pode aparecer
    const raw: unknown =
      cab.cnpj ??
      b1.cnpj ??
      b1.cnpj_orgao ??
      b1["CNPJ"] ??
      b1["cnpj_contratante"] ??
      null;
    if (!raw) return null;
    const cleaned = String(raw).replace(/\D/g, "");
    return cleaned.length === 14 ? cleaned : null;
  })();

  const orgaoNome = (() => {
    const r = analise.resumoExecutivo ?? {};
    const cab = extractedData?.cabecalho ?? {};
    return String(r.orgao ?? cab.orgao ?? "");
  })();

  // Determinar primeira aba com conteúdo
  const defaultTab =
    resumoTexto ? "resumo" :
    pontosTexto ? "pontos" :
    habilitacaoTexto ? "habilitacao" :
    hasItems ? "itens" :
    "parecer";

  const tabs = [
    { value: "resumo",       label: "Resumo",           icon: <FileText className="w-3.5 h-3.5" />,      text: resumoTexto },
    { value: "pontos",       label: "Pontos Críticos",   icon: <AlertTriangle className="w-3.5 h-3.5" />, text: pontosTexto },
    { value: "proposta",     label: "Proposta",          icon: <ClipboardList className="w-3.5 h-3.5" />, text: propostaTexto },
    { value: "habilitacao",  label: "Habilitação",       icon: <ShieldCheck className="w-3.5 h-3.5" />,   text: habilitacaoTexto },
    { value: "checklist",    label: "Checklist",         icon: <CheckSquare className="w-3.5 h-3.5" />,   text: checklistTexto },
    { value: "juridica",     label: "Jurídica",          icon: <Scale className="w-3.5 h-3.5" />,         text: juridicaTexto },
    { value: "estrategia",   label: "Estratégia",        icon: <Target className="w-3.5 h-3.5" />,        text: estrategiaTexto },
    { value: "objeto",       label: "Objeto",            icon: <Target className="w-3.5 h-3.5" />,        text: objetoTexto },
    { value: "identificacao", label: "Identificação",    icon: <DollarSign className="w-3.5 h-3.5" />,   text: identificacaoTexto },
    { value: "itens",        label: `Itens (${itens.length})`, icon: <Package className="w-3.5 h-3.5" />, text: hasItems ? "items" : "" },
    { value: "parecer",      label: "Parecer Completo",  icon: <BookOpen className="w-3.5 h-3.5" />,      text: summary },
    { value: "saude",        label: "Saúde do Órgão",    icon: <HeartPulse className="w-3.5 h-3.5" />,     text: "saude" },
  ].filter((t) => t.text);

  if (tabs.length === 0) {
    return <BlockContent text={summary} />;
  }

  return (
    <Tabs defaultValue={defaultTab}>
      <TabsList>
        {tabs.map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value}>
            {tab.icon}
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList>

      <TabsContent value="resumo">
        {resumoTexto ? <KVTable text={resumoTexto} /> : <EmptyState label="resumo" />}
      </TabsContent>

      <TabsContent value="pontos">
        {pontosTexto ? <ChecklistView text={pontosTexto} /> : <EmptyState label="pontos críticos" />}
      </TabsContent>

      <TabsContent value="proposta">
        {propostaTexto ? <BlockContent text={propostaTexto} /> : <EmptyState label="proposta" />}
      </TabsContent>

      <TabsContent value="habilitacao">
        {habilitacaoTexto ? <BlockContent text={habilitacaoTexto} /> : <EmptyState label="habilitação" />}
      </TabsContent>

      <TabsContent value="checklist">
        {checklistTexto ? <ChecklistView text={checklistTexto} /> : <EmptyState label="checklist" />}
      </TabsContent>

      <TabsContent value="juridica">
        {juridicaTexto ? <BlockContent text={juridicaTexto} /> : <EmptyState label="jurídica" />}
      </TabsContent>

      <TabsContent value="estrategia">
        {estrategiaTexto ? <BlockContent text={estrategiaTexto} /> : <EmptyState label="estratégia" />}
      </TabsContent>

      <TabsContent value="objeto">
        {objetoTexto ? <BlockContent text={objetoTexto} /> : <EmptyState label="objeto" />}
      </TabsContent>

      <TabsContent value="identificacao">
        {identificacaoTexto ? <BlockContent text={identificacaoTexto} /> : <EmptyState label="identificação" />}
      </TabsContent>

      <TabsContent value="itens">
        {hasItems ? <ItensTable itens={itens} /> : <EmptyState label="itens" />}
      </TabsContent>

      <TabsContent value="parecer">
        <BlockContent text={summary} />
      </TabsContent>

      <TabsContent value="saude">
        <OrgaoSaudeCard cnpj={cnpjOrgao} orgaoNome={orgaoNome} />
      </TabsContent>
    </Tabs>
  );
}

function ItensTable({ itens }: { itens: ExtractedItem[] }) {
  const sorted = [...itens].sort((a, b) => {
    const na = parseInt(String(a.numero || "0").replace(/\D/g, "") || "0", 10);
    const nb = parseInt(String(b.numero || "0").replace(/\D/g, "") || "0", 10);
    return na - nb;
  });
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 border-b border-slate-200">
          <tr>
            <th className="text-left px-3 py-2.5 font-semibold text-slate-700 w-10">#</th>
            <th className="text-left px-3 py-2.5 font-semibold text-slate-700">Descrição</th>
            <th className="text-right px-3 py-2.5 font-semibold text-slate-700 w-20">Qtd</th>
            <th className="text-left px-3 py-2.5 font-semibold text-slate-700 w-14">Un.</th>
            <th className="text-right px-3 py-2.5 font-semibold text-slate-700 w-32">V. Unitário</th>
            <th className="text-right px-3 py-2.5 font-semibold text-slate-700 w-32">V. Total</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((item, i) => (
            <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-slate-50/60"}>
              <td className="px-3 py-2 text-slate-400 text-xs">{item.numero || i + 1}</td>
              <td className="px-3 py-2 text-slate-700 leading-snug">
                {item.descricao || item.descricaoTecnica || item.description || "—"}
              </td>
              <td className="px-3 py-2 text-right text-slate-700 tabular-nums">
                {String(item.quantidade || item.quantity || "—")}
              </td>
              <td className="px-3 py-2 text-slate-500 uppercase text-xs">
                {item.unidade || item.unit || "—"}
              </td>
              <td className="px-3 py-2 text-right text-slate-700 tabular-nums">
                {item.valorUnitario || item.valorUnitarioEstimado || "—"}
              </td>
              <td className="px-3 py-2 text-right font-semibold text-slate-900 tabular-nums">
                {item.valorTotal || item.valorTotalEstimado || "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ChecklistView({ text }: { text: string }) {
  const lines = text
    .replace(/\*\*/g, "")
    .split("\n")
    .filter((l) => l.trim());

  // Detecta formato JSON-like "item_edital | risco | consequencia" de bloco_2
  const isRiscoFormat = lines.some(
    (l) => l.includes("item_edital:") || l.includes("risco:") || l.includes("Risco:")
  );

  if (isRiscoFormat) {
    // Agrupa blocos separados por linha vazia ou pelo padrão "N. ..."
    const groups: string[][] = [];
    let cur: string[] = [];
    for (const l of lines) {
      if (!l.trim()) { if (cur.length) { groups.push(cur); cur = []; } continue; }
      if (/^\d+\.\s/.test(l.trim()) && cur.length) { groups.push(cur); cur = []; }
      cur.push(l.trim());
    }
    if (cur.length) groups.push(cur);

    return (
      <div className="max-h-[55vh] overflow-y-auto space-y-2 pr-1">
        {groups.map((g, i) => {
          const ref = g.find((l) => /item_edital:/i.test(l))?.replace(/.*item_edital:\s*/i, "") || g[0];
          const risco = g.find((l) => /^risco:/i.test(l))?.replace(/.*risco:\s*/i, "");
          const conseq = g.find((l) => /consequencia:|consequência:/i.test(l))?.replace(/.*consequen[cç][iî]a:\s*/i, "");
          const rest = g.filter((l) =>
            !/item_edital:|^risco:|consequencia:|consequência:/i.test(l) && l !== ref
          );
          return (
            <div key={i} className="bg-white border border-amber-200 rounded-lg p-3 text-sm">
              <div className="flex items-start gap-2">
                <span className="flex-shrink-0 w-5 h-5 rounded-full bg-amber-100 text-amber-700 text-xs font-bold flex items-center justify-center">{i + 1}</span>
                <div className="flex-1 space-y-1">
                  <p className="font-medium text-slate-800 leading-snug">{ref}</p>
                  {risco && <p className="text-amber-700 text-xs"><span className="font-semibold">Risco:</span> {risco}</p>}
                  {conseq && <p className="text-slate-600 text-xs"><span className="font-semibold">Consequência:</span> {conseq}</p>}
                  {rest.map((r, j) => <p key={j} className="text-slate-600 text-xs">{r}</p>)}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="max-h-[55vh] overflow-y-auto space-y-1.5 pr-1">
      {lines.map((line, i) => {
        const isBullet = /^[-•*→►]\s/.test(line.trim());
        const isNumber = /^\d+[.)]\s/.test(line.trim());
        const isHeading =
          line.trim().length < 80 && line.trim().endsWith(":") && !isBullet;

        if (isHeading) {
          return (
            <p
              key={i}
              className="text-xs font-semibold text-slate-500 uppercase tracking-wide mt-3 mb-1"
            >
              {line.trim().replace(/:$/, "")}
            </p>
          );
        }

        if (isBullet || isNumber) {
          const content = line.trim().replace(/^[-•*→►\d.)]\s*/, "");
          return (
            <label key={i} className="flex items-start gap-2.5 cursor-pointer group">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer flex-shrink-0"
              />
              <span className="text-sm text-slate-700 leading-snug group-hover:text-slate-900">
                {content}
              </span>
            </label>
          );
        }

        return (
          <p key={i} className="text-sm text-slate-600 leading-relaxed pl-0.5">
            {line.trim()}
          </p>
        );
      })}
    </div>
  );
}

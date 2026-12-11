import { getBidById } from "@/lib/bids-data";
import { formatDate } from "@/lib/utils";
import { PrintButton } from "./print-button";

export const dynamic = "force-dynamic";

const clean = (s?: string | null) =>
  typeof s === "string" ? s.replace(/\*\*/g, "").trim() : s;

const first = (...vals: unknown[]) =>
  vals.find((v) => {
    if (v == null) return false;
    if (typeof v === "string") return v.trim().length > 0;
    if (typeof v === "object") return Object.keys(v as object).length > 0;
    return true;
  });

function Block({ value }: { value: unknown }) {
  if (value == null) return null;
  if (typeof value === "string") {
    return (
      <div className="whitespace-pre-wrap text-[11px] leading-relaxed text-slate-800">
        {clean(value)}
      </div>
    );
  }
  if (Array.isArray(value)) {
    return (
      <ul className="list-disc pl-5 space-y-1 text-[11px] text-slate-800">
        {value.map((v, i) => (
          <li key={i}>{typeof v === "object" ? JSON.stringify(v) : String(v)}</li>
        ))}
      </ul>
    );
  }
  if (typeof value === "object") {
    return (
      <dl className="space-y-1.5">
        {Object.entries(value as Record<string, unknown>).map(([k, v]) => (
          <div key={k} className="text-[11px]">
            <dt className="font-semibold text-slate-600 inline">{k}: </dt>
            <dd className="inline text-slate-800">
              {v == null
                ? "—"
                : typeof v === "object"
                ? JSON.stringify(v)
                : String(v)}
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return <div className="text-[11px] text-slate-800">{String(value)}</div>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-5 break-inside-avoid">
      <h2 className="text-[12px] font-bold uppercase tracking-wide text-blue-900 border-b border-blue-900/40 pb-1 mb-2">
        {title}
      </h2>
      {children}
    </section>
  );
}

export default async function ParecerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const lic = await getBidById(id);
  if (!lic) {
    return <p className="p-8 text-sm text-slate-600">Licitação não encontrada.</p>;
  }

  const de =
    lic.dadosEstruturados && typeof lic.dadosEstruturados === "object"
      ? (lic.dadosEstruturados as any)
      : null;
  const cab =
    lic.cabecalho && typeof lic.cabecalho === "object"
      ? (lic.cabecalho as any)
      : null;
  const analise = de?.analise || {};
  const resumoExec = analise.resumoExecutivo || {};
  const bid = lic.bid;

  // Itens: prioridade ProposalItem (tem código PNCP) → BidItem → itensExtraidos
  const propItems =
    bid?.proposal?.flatMap((p: any) => p.proposalItem || []) || [];
  const bidItems = bid?.bidItem || [];
  const extItems = Array.isArray(lic.itensExtraidos)
    ? lic.itensExtraidos
    : Array.isArray(de?.itens)
    ? de.itens
    : [];

  const itensTabela =
    propItems.length > 0
      ? propItems.map((it: any, i: number) => ({
          num: it.codigoItem || it.loteItem || String(i + 1),
          desc: it.descricaoItem || "—",
          un: "UN",
          qtd: it.quantidadeItem ?? "—",
          vu: it.valorOrcado ?? it.valorUnitario ?? "—",
          vt: "—",
        }))
      : bidItems.length > 0
      ? bidItems.map((it: any, i: number) => ({
          num: String(i + 1),
          desc: it.description,
          un: it.unit || "UN",
          qtd: it.quantity,
          vu: it.referencePrice ?? "—",
          vt: "—",
        }))
      : (extItems as any[]).map((it: any, i: number) => ({
          num: it.numero || String(i + 1),
          desc: it.descricaoTecnica || it.descricao || "—",
          un: it.unidade || it.unit || "UN",
          qtd: it.quantidade ?? it.quantity ?? "—",
          vu: it.valorUnitarioEstimado ?? "—",
          vt: it.valorTotalEstimado ?? "—",
        }));

  const brl = (v: unknown) => {
    const n = typeof v === "string" ? parseFloat(v.replace(/[^\d,.-]/g, "").replace(",", ".")) : Number(v);
    return Number.isFinite(n)
      ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
      : v != null && v !== ""
      ? String(v)
      : "—";
  };

  const infoRows: [string, unknown][] = [
    ["Órgão", lic.orgao || bid?.orgao],
    ["CNPJ do órgão", resumoExec.cnpj || analise.cnpj],
    ["Modalidade", first(cab?.modalidade, de?.cabecalho?.modalidade, resumoExec.modalidade)],
    ["Número do Edital", first(cab?.numeroEdital, lic.numeroEdital, de?.cabecalho?.numeroEdital, resumoExec.numeroCompleto)],
    ["Processo", first(cab?.numeroProcesso, lic.numeroProcesso, de?.cabecalho?.numeroProcesso)],
    ["Ano", first(cab?.ano, lic.ano, de?.cabecalho?.ano)],
    ["Valor estimado", first(resumoExec.valorEstimadoTotal, de?.cabecalho?.valorEstimado, cab?.valorEstimado)],
    ["Sessão pública", first(resumoExec.dataHoraSessao, analise.dataHoraSessao, de?.dataEncerramento)],
    ["Publicação", first(de?.dataPublicacao, cab?.dataPublicacao, lic.createdAt ? formatDate(lic.createdAt) : null)],
    ["Portal", first(cab?.portalEletronico, resumoExec.portal, de?.cabecalho?.portal)],
    ["Empresa participante", bid?.company?.name || lic.importJob?.company?.name],
  ];

  const secoes: { titulo: string; valor: unknown }[] = [
    { titulo: "1. Identificação", valor: first(lic.bloco1_identificacao, de?.bloco_1_resumo_executivo, analise.bloco1_identificacao) },
    { titulo: "2. Objeto", valor: first(lic.bloco2_objeto, de?.bloco2_objeto, analise.bloco2_objeto, bid?.description) },
    { titulo: "3. Resumo Executivo", valor: first(lic.resumoExecutivo, de?.resumoExecutivo, resumoExec) },
    { titulo: "4. Pontos Críticos e Riscos", valor: first(lic.pontosCriticos, de?.pontosCriticos, de?.bloco_2_pontos_criticos) },
    { titulo: "5. Documentos de Habilitação", valor: first(lic.documentosHabilitacao, de?.documentosHabilitacao, de?.bloco_4_habilitacao, lic.bloco3_habilitacao_juridica, analise.bloco3_habilitacao_juridica) },
    { titulo: "6. Qualificação Econômica", valor: first(lic.bloco4_qualificacao_economica, analise.bloco4_qualificacao_economica) },
    { titulo: "7. Qualificação Técnica", valor: first(lic.bloco5_qualificacao_tecnica, analise.bloco5_qualificacao_tecnica) },
    { titulo: "8. Sanções", valor: first(lic.bloco6_sancoes, analise.bloco6_sancoes) },
    { titulo: "9. Pagamento", valor: first(lic.bloco7_pagamento, analise.bloco7_pagamento) },
    { titulo: "10. Estrutura da Proposta", valor: first(lic.estruturaProposta, de?.estruturaProposta, de?.bloco_3_estruturacao_proposta) },
    { titulo: "11. Checklist de Participação", valor: first(de?.checklist, de?.bloco_5_checklist_participacao) },
    { titulo: "12. Análise Jurídica e Estratégica", valor: first(lic.analiseJuridica, de?.analiseJuridica, de?.bloco_6_analise_juridica_estrategica) },
    { titulo: "13. Sugestões Táticas", valor: first(lic.estrategiaRecomendada, de?.sugestoesTaticas, de?.bloco_7_sugestoes_taticas) },
    { titulo: "14. Alertas", valor: first(lic.bloco8_alertas, analise.bloco8_alertas, lic.cronograma) },
  ].filter((s) => s.valor != null);

  return (
    <div className="parecer-doc mx-auto max-w-3xl bg-white p-8 md:p-12 text-slate-900">
      <style>{`
        @media print {
          aside, header, nav, .no-print { display: none !important; }
          body { background: #fff !important; }
          .parecer-doc { max-width: 100% !important; padding: 0 !important; }
          @page { size: A4; margin: 14mm; }
        }
      `}</style>

      <div className="no-print mb-6 flex items-center justify-between">
        <p className="text-xs text-slate-500">
          Documento gerado pelo LiciteAgora — {new Date().toLocaleDateString("pt-BR")}
        </p>
        <PrintButton />
      </div>

      {/* Capa */}
      <header className="border-b-4 border-blue-900 pb-4 mb-6">
        <p className="text-[10px] uppercase tracking-widest text-blue-900 font-bold">
          LiciteAgora · Análise do Edital com IA
        </p>
        <h1 className="text-xl font-bold text-slate-900 mt-1 leading-snug">
          {clean(lic.bloco2_objeto) ||
            clean(de?.bloco2_objeto) ||
            clean(bid?.description) ||
            "Análise do Edital"}
        </h1>
        <p className="text-sm text-slate-600 mt-1">{lic.orgao || bid?.orgao}</p>
      </header>

      {/* Dados da licitação */}
      <Section title="Dados da Licitação">
        <table className="w-full text-[11px]">
          <tbody>
            {infoRows
              .filter(([, v]) => v != null && v !== "")
              .map(([k, v]) => (
                <tr key={k} className="border-b border-slate-100">
                  <td className="py-1 pr-4 font-semibold text-slate-600 w-44 align-top">{k}</td>
                  <td className="py-1 text-slate-800">{String(v)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </Section>

      {secoes.map((s) => (
        <Section key={s.titulo} title={s.titulo}>
          <Block value={s.valor} />
        </Section>
      ))}

      {itensTabela.length > 0 && (
        <Section title={`Itens da Licitação (${itensTabela.length})`}>
          <table className="w-full text-[10px] border-collapse">
            <thead>
              <tr className="bg-blue-900 text-white">
                <th className="border border-blue-800 px-1.5 py-1 text-left w-10">Nº</th>
                <th className="border border-blue-800 px-1.5 py-1 text-left">Descrição</th>
                <th className="border border-blue-800 px-1.5 py-1 text-center w-12">Un</th>
                <th className="border border-blue-800 px-1.5 py-1 text-right w-14">Qtd</th>
                <th className="border border-blue-800 px-1.5 py-1 text-right w-20">Vl. Unit.</th>
                <th className="border border-blue-800 px-1.5 py-1 text-right w-20">Vl. Total</th>
              </tr>
            </thead>
            <tbody>
              {itensTabela.map((it, i) => (
                <tr key={i} className={i % 2 ? "bg-slate-50" : ""}>
                  <td className="border border-slate-200 px-1.5 py-1">{it.num}</td>
                  <td className="border border-slate-200 px-1.5 py-1">{it.desc}</td>
                  <td className="border border-slate-200 px-1.5 py-1 text-center">{it.un}</td>
                  <td className="border border-slate-200 px-1.5 py-1 text-right">
                    {typeof it.qtd === "number" ? it.qtd.toLocaleString("pt-BR") : it.qtd}
                  </td>
                  <td className="border border-slate-200 px-1.5 py-1 text-right">{brl(it.vu)}</td>
                  <td className="border border-slate-200 px-1.5 py-1 text-right">{brl(it.vt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      <footer className="mt-8 pt-3 border-t border-slate-200 text-[9px] text-slate-400 text-center">
        Análise gerada por IA — revise sempre o edital original antes de decidir. Fonte: PNCP.
      </footer>
    </div>
  );
}

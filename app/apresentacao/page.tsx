"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, Suspense } from "react";
import {
  Zap, FileText, BarChart2, Bell, Shield, CheckCircle,
  Users, Settings, TrendingUp, Clock, AlertTriangle,
  ChevronDown, ChevronUp, ArrowRight, Building2, BookOpen,
  Receipt, FileCheck, Package, CreditCard, PartyPopper,
} from "lucide-react";

const PRIMARY = "#1c3572";
const ACCENT = "#f07a0a";
const SUCCESS = "#34c38f";
const WARNING = "#f1b44c";
const DANGER = "#f46a6a";

// ─── Dados ───────────────────────────────────────────────────────────────────

const modulos = [
  {
    id: "dashboard",
    icon: BarChart2,
    rota: "/",
    titulo: "Dashboard",
    cor: PRIMARY,
    resumo: "Visão consolidada de todos os indicadores da operação em tempo real.",
    recursos: [
      "Contadores: licitações, ATAs, propostas e empenhos ativos",
      "Alertas visuais por urgência (verde / amarelo / vermelho)",
      "Relatórios BI fixados para acesso rápido",
      "Cards configuráveis por permissão de usuário",
    ],
  },
  {
    id: "ia",
    icon: Zap,
    rota: "/imports",
    titulo: "Importação com IA",
    cor: "#7c3aed",
    resumo: "Upload do edital em PDF → IA extrai tudo e gera parecer jurídico completo em segundos.",
    recursos: [
      "Upload de PDF/DOCX (até 100 MB, múltiplos arquivos)",
      "Extração automática: órgão, processo, itens, datas, valores",
      "Parecer jurídico em 8 blocos estruturados pela IA",
      "Preview completo antes de confirmar a importação",
      "Deduplicação automática de licitações já cadastradas",
    ],
    destaque: "8 blocos do parecer: Identificação · Objeto · Habilitação Jurídica · Qualificação Econômica · Qualificação Técnica · Sanções · Pagamento · Alertas e Riscos",
  },
  {
    id: "licitacoes",
    icon: FileText,
    rota: "/bids",
    titulo: "Licitações",
    cor: "#0891b2",
    resumo: "Gestão completa do pipeline de processos licitatórios.",
    recursos: [
      "Listagem com filtros, ordenação e busca avançada",
      "Dados: órgão, processo, modalidade, data, empresa",
      "Parecer jurídico expandível inline",
      "Status do processo (preparação, enviada, vencida, perdida)",
      "Acesso direto à proposta vinculada",
    ],
  },
  {
    id: "propostas",
    icon: FileCheck,
    rota: "/proposals",
    titulo: "Propostas",
    cor: "#059669",
    resumo: "Monte propostas profissionais com cálculo automático de margens e gere o PDF em um clique.",
    recursos: [
      "Tabela editável com custo, venda e margem calculada automaticamente",
      "Importação de itens via planilha Excel (.xlsx)",
      "Sugestão de produto do catálogo via IA",
      "Geração de proposta comercial em PDF no padrão oficial",
      "Cabeçalho com órgão + edital + dados da empresa + dados bancários",
      "Tabela de itens, total por extenso, validade, declarações e assinatura",
    ],
    destaque: "PDF gerado segue o padrão exigido em portais de licitação pública",
  },
  {
    id: "atas",
    icon: AlertTriangle,
    rota: "/atas",
    titulo: "ATAs de Registro de Preços",
    cor: WARNING,
    resumo: "Nunca mais perca uma ATA por vencimento. Controle de vigência com alertas automáticos.",
    recursos: [
      "Registro com data início e fim de vigência",
      "Sistema de cores por urgência: verde (>245d) / amarelo (125–244d) / vermelho (<125d)",
      "Saldo disponível por item (contratado − empenhado − entregue)",
      "Separação visual entre ATAs abertas e concluídas",
      "Alertas por e-mail configuráveis (60, 30, 15 e 7 dias antes)",
    ],
  },
  {
    id: "empenhos",
    icon: Receipt,
    rota: "/empenhos",
    titulo: "Empenhos",
    cor: "#d97706",
    resumo: "Rastreamento completo de cada empenho do início à entrega.",
    recursos: [
      "Vinculado à ATA de origem",
      "Itens do empenho com quantidade e valores",
      "Status de entrega: pendente, parcial, entregue, vencido",
      "Alertas de prazo de entrega próximo",
      "Controle de transportadora responsável",
    ],
  },
  {
    id: "certidoes",
    icon: Shield,
    rota: "/certidoes",
    titulo: "Certidões",
    cor: SUCCESS,
    resumo: "Carteira digital de habilitação. Nunca mais seja inabilitado por certidão vencida.",
    recursos: [
      "Certidão federal, estadual, municipal, FGTS, trabalhista e outras",
      "Status por cores: Válida ✅ / Vencendo ⚠️ / Vencida ❌",
      "Arquivo digitalizado anexado a cada certidão",
      "Alertas automáticos por e-mail (cron job diário)",
      "Widget de urgência no Dashboard",
    ],
  },
  {
    id: "catalogo",
    icon: BookOpen,
    rota: "/catalog",
    titulo: "Catálogo de Produtos",
    cor: "#7c3aed",
    resumo: "Base de produtos da empresa usada pela IA para sugerir matches com itens do edital.",
    recursos: [
      "Descrição técnica, marca, modelo e certificações",
      "Sugestão automática na montagem de propostas",
      "Vinculação com itens da proposta",
    ],
  },
  {
    id: "bi",
    icon: BarChart2,
    rota: "/",
    titulo: "BI & Relatórios",
    cor: "#0891b2",
    resumo: "Relatórios customizáveis com gráficos interativos fixados no Dashboard.",
    recursos: [
      "Motor de relatórios com dimensões, métricas e filtros",
      "Gráficos: barra, linha, pizza e tabela",
      "Relatórios fixados no Dashboard para acesso rápido",
      "Templates HTML com Handlebars para impressão",
    ],
  },
  {
    id: "config",
    icon: Settings,
    rota: "/config",
    titulo: "Configurações",
    cor: "#64748b",
    resumo: "Gestão completa da organização: usuários, empresas, financeiro e mais.",
    recursos: [
      "Usuários com 4 níveis de cargo (Admin / Gerente / Usuário / Visualizador)",
      "Mais de 20 permissões granulares por módulo",
      "Convite por e-mail com token seguro",
      "Cadastro de empresas com CNPJ, endereço e contato",
      "Contas bancárias e movimentações financeiras",
      "Transportadoras parceiras",
    ],
  },
  {
    id: "financeiro",
    icon: CreditCard,
    rota: "/financeiro",
    titulo: "Financeiro",
    cor: "#0f766e",
    resumo: "Controle de contas bancárias, movimentações e baixa automática de empenhos.",
    recursos: [
      "Múltiplas contas bancárias com saldo em tempo real",
      "Lançamentos de entrada e saída manuais",
      "Transferências entre contas com rastreamento",
      "Baixa de empenho gera lançamento automático de entrada",
      "Correção de tipo de movimento (entrada ↔ saída)",
      "Extrato completo por conta e período",
    ],
  },
];

const permissoes = [
  "canViewBids", "canCreateBids", "canEditBids", "canDeleteBids",
  "canViewProposals", "canCreateProposals", "canEditProposals",
  "canViewAtas", "canCreateAtas", "canViewCommitments", "canCreateCommitments",
  "canAccessConfig", "canManageUsers", "canViewCertidoes",
];

const diferenciais = [
  { icon: Zap,          titulo: "IA especializada em licitações",   desc: "Não é uma IA genérica. Os prompts são calibrados para a legislação brasileira (Lei 14.133/2021), extraindo riscos jurídicos específicos de editais públicos." },
  { icon: Shield,       titulo: "Multi-tenant com isolamento total", desc: "Cada organização vê apenas seus próprios dados. Arquitetura segura desde o banco de dados até as permissões de API." },
  { icon: Bell,         titulo: "Alertas proativos por e-mail",      desc: "O sistema trabalha enquanto você dorme. Cron jobs diários verificam certidões, ATAs e empenhos e enviam notificações automáticas." },
  { icon: FileText,     titulo: "PDF oficial em 1 clique",           desc: "A proposta gerada já sai no formato correto para portais públicos: cabeçalho, razão social, CNPJ, dados bancários, tabela de itens e assinatura." },
  { icon: Users,        titulo: "Controle granular de equipe",       desc: "Um financeiro não precisa ver propostas. Um comercial não precisa ver empenhos. Defina o que cada pessoa acessa." },
  { icon: TrendingUp,   titulo: "Ciclo completo numa plataforma",    desc: "Da leitura do edital ao empenho entregue, sem sair do sistema. Sem planilha, sem pasta de e-mail, sem papel." },
];

const fluxo = [
  { n: "1", titulo: "Edital publicado",    desc: "O órgão publica o edital. Você faz download do PDF do portal." },
  { n: "2", titulo: "Upload no sistema",   desc: "Arrastra o PDF. A IA processa, extrai dados e gera o parecer jurídico." },
  { n: "3", titulo: "Análise do parecer",  desc: "Leia os 8 blocos: riscos, habilitação, prazos, checklist de participação." },
  { n: "4", titulo: "Monta a proposta",    desc: "Preenche preços, calcula margens, a IA sugere produtos do catálogo." },
  { n: "5", titulo: "Gera o PDF",          desc: "Um clique exporta a proposta no formato oficial para o portal." },
  { n: "6", titulo: "Venceu!",             desc: "Cadastra a ATA, define vigência. O sistema monitora prazos e saldos." },
  { n: "7", titulo: "Empenho recebido",    desc: "Registra o empenho, itens e prazo de entrega. Controla o status." },
  { n: "8", titulo: "Entrega concluída",   desc: "Marca como entregue. Histórico completo do processo em um lugar." },
];

// ─── Componente de módulo expansível ─────────────────────────────────────────

function ModuloCard({ m }: { m: typeof modulos[0] }) {
  const [aberto, setAberto] = useState(false);
  const Icon = m.icon;
  return (
    <div className="rounded-2xl border border-[#e2e8f0] bg-white overflow-hidden shadow-sm hover:shadow-md transition-shadow">
      <button
        className="w-full flex items-start gap-4 p-5 text-left"
        onClick={() => setAberto(!aberto)}
      >
        <div className="flex-shrink-0 h-11 w-11 rounded-xl flex items-center justify-center" style={{ background: m.cor + "1a" }}>
          <Icon className="h-5 w-5" style={{ color: m.cor }} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[#1c3572]">{m.titulo}</span>
            <span className="text-xs text-[#74788d] font-mono flex-shrink-0">{m.rota}</span>
          </div>
          <p className="text-sm text-[#74788d] mt-0.5 leading-snug">{m.resumo}</p>
        </div>
        <div className="flex-shrink-0 mt-0.5">
          {aberto
            ? <ChevronUp className="h-4 w-4 text-[#74788d]" />
            : <ChevronDown className="h-4 w-4 text-[#74788d]" />}
        </div>
      </button>

      {aberto && (
        <div className="border-t border-[#e2e8f0] px-5 pb-5 pt-4 bg-[#f8f9fb]">
          <ul className="space-y-2">
            {m.recursos.map((r) => (
              <li key={r} className="flex items-start gap-2 text-sm text-[#495057]">
                <CheckCircle className="h-4 w-4 flex-shrink-0 mt-0.5" style={{ color: SUCCESS }} />
                {r}
              </li>
            ))}
          </ul>
          {m.destaque && (
            <div className="mt-4 text-xs px-3 py-2.5 rounded-lg border font-medium leading-relaxed" style={{ background: m.cor + "10", borderColor: m.cor + "30", color: m.cor }}>
              {m.destaque}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Página ──────────────────────────────────────────────────────────────────

function ApresentacaoContent() {
  const searchParams = useSearchParams();
  const isNew = searchParams.get("new") === "1";

  return (
    <div className="min-h-screen bg-white text-[#343a40] antialiased">

      {/* BANNER DE BOAS-VINDAS (apenas para novos usuários) */}
      {isNew && (
        <div className="w-full px-6 py-4 flex items-center justify-between gap-4 flex-wrap" style={{ background: "#f0fdf4", borderBottom: "1px solid #bbf7d0" }}>
          <div className="flex items-center gap-3">
            <PartyPopper className="w-5 h-5 text-green-600 shrink-0" />
            <p className="text-sm font-semibold text-green-800">
              Conta criada com sucesso! Explore o sistema abaixo e depois entre para começar.
            </p>
          </div>
          <Link
            href="/"
            className="shrink-0 text-sm font-bold px-5 py-2 rounded-lg text-white flex items-center gap-2"
            style={{ background: "#16a34a" }}
          >
            Entrar no sistema <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      )}

      {/* NAV */}
      <nav className="sticky top-0 z-50 bg-white/95 backdrop-blur border-b border-[#e2e8f0]">
        <div className="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between">
          <Image src="/logo_light.png" alt="LiciteAgora" width={130} height={40} className="object-contain" priority />
          <div className="flex items-center gap-3">
            {isNew ? (
              <Link href="/" className="text-sm font-semibold px-4 py-2 rounded-lg text-white flex items-center gap-1.5" style={{ background: PRIMARY }}>
                Entrar no sistema <ArrowRight className="w-4 h-4" />
              </Link>
            ) : (
              <>
                <Link href="/login" className="text-sm text-[#74788d] hover:text-[#1c3572] transition-colors font-medium">Entrar</Link>
                <Link href="/signup" className="text-sm font-semibold px-4 py-2 rounded-lg text-white" style={{ background: PRIMARY }}>
                  Começar grátis
                </Link>
              </>
            )}
          </div>
        </div>
      </nav>

      {/* CAPA */}
      <section className="py-20 px-6" style={{ background: `linear-gradient(150deg, ${PRIMARY} 0%, #0f1f4a 100%)` }}>
        <div className="max-w-5xl mx-auto">
          <div className="flex flex-col lg:flex-row items-center gap-12">
            <div className="text-white text-center lg:text-left flex-1">
              <div className="inline-block text-xs font-bold uppercase tracking-widest px-3 py-1 rounded-full mb-5"
                style={{ background: "rgba(240,122,10,0.2)", color: "#fbb566" }}>
                Apresentação completa do sistema
              </div>
              <h1 className="text-4xl lg:text-5xl font-black leading-tight mb-5">
                Controle de<br />
                <span style={{ color: "#fbb566" }}>Licitações Públicas</span>
              </h1>
              <p className="text-blue-100 text-lg leading-relaxed mb-6">
                Plataforma SaaS multi-tenant para empresas fornecedoras que participam de licitações públicas no Brasil. Do edital ao empenho, tudo em um lugar.
              </p>
              <div className="flex flex-wrap gap-3 justify-center lg:justify-start text-sm">
                {["Multi-tenant", "IA com GPT-4o", "PDF oficial", "Alertas automáticos", "Permissões granulares"].map((tag) => (
                  <span key={tag} className="px-3 py-1 rounded-full border border-white/20 text-blue-200 bg-white/5">{tag}</span>
                ))}
              </div>
            </div>

            {/* Métricas de impacto */}
            <div className="grid grid-cols-2 gap-4 flex-shrink-0">
              {[
                { valor: "8",      label: "Blocos de parecer jurídico",  cor: "#fbb566" },
                { valor: "20+",    label: "Permissões configuráveis",    cor: SUCCESS },
                { valor: "100%",   label: "Do edital ao empenho",        cor: "#60a5fa" },
                { valor: "24/7",   label: "Alertas automáticos",         cor: ACCENT },
              ].map(({ valor, label, cor }) => (
                <div key={label} className="bg-white/10 rounded-2xl p-5 border border-white/10 text-center backdrop-blur">
                  <p className="text-3xl font-black" style={{ color: cor }}>{valor}</p>
                  <p className="text-xs text-blue-200 mt-1 leading-tight">{label}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* PÚBLICO-ALVO */}
      <section className="py-16 px-6 bg-[#f8f9fb]">
        <div className="max-w-5xl mx-auto">
          <h2 className="text-2xl font-bold text-[#1c3572] mb-8 text-center">Para quem é o sistema</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {[
              { icon: Building2, titulo: "Empresas fornecedoras",     desc: "Distribuidoras, prestadoras de TI, construtoras e qualquer empresa que venda para prefeituras, estados e autarquias." },
              { icon: FileText,  titulo: "Assessorias de licitação",  desc: "Escritórios que gerenciam processos licitatórios para múltiplos clientes, com isolamento total entre organizações." },
              { icon: Package,   titulo: "Indústria e comércio",      desc: "Fabricantes e distribuidoras que participam de pregões eletrônicos e precisam controlar ATAs e empenhos simultaneamente." },
            ].map(({ icon: Icon, titulo, desc }) => (
              <div key={titulo} className="bg-white rounded-2xl border border-[#e2e8f0] p-5 shadow-sm">
                <div className="h-10 w-10 rounded-xl flex items-center justify-center mb-3" style={{ background: "#e8edf8" }}>
                  <Icon className="h-5 w-5" style={{ color: PRIMARY }} />
                </div>
                <h3 className="font-bold text-[#1c3572] mb-1">{titulo}</h3>
                <p className="text-sm text-[#74788d] leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FLUXO COMPLETO */}
      <section className="py-16 px-6 bg-white">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-10">
            <h2 className="text-2xl font-bold text-[#1c3572]">Fluxo completo de operação</h2>
            <p className="text-[#74788d] text-sm mt-1">Do edital publicado à entrega registrada — 8 etapas controladas no sistema</p>
          </div>
          <div className="relative">
            {/* Linha conectora */}
            <div className="absolute left-5 top-6 bottom-6 w-0.5 bg-[#e2e8f0] hidden sm:block" />
            <div className="space-y-4">
              {fluxo.map(({ n, titulo, desc }, i) => (
                <div key={n} className="flex items-start gap-4">
                  <div
                    className="relative z-10 flex-shrink-0 h-10 w-10 rounded-full flex items-center justify-center text-sm font-black text-white shadow-sm"
                    style={{ background: i < 5 ? PRIMARY : SUCCESS }}
                  >
                    {n}
                  </div>
                  <div className="flex-1 bg-[#f8f9fb] rounded-xl border border-[#e2e8f0] px-4 py-3">
                    <p className="font-semibold text-[#343a40] text-sm">{titulo}</p>
                    <p className="text-xs text-[#74788d] mt-0.5">{desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* MÓDULOS */}
      <section className="py-16 px-6 bg-[#f8f9fb]">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-10">
            <h2 className="text-2xl font-bold text-[#1c3572]">Módulos do sistema</h2>
            <p className="text-[#74788d] text-sm mt-1">Clique em qualquer módulo para ver os recursos detalhados</p>
          </div>
          <div className="space-y-3">
            {modulos.map((m) => <ModuloCard key={m.id} m={m} />)}
          </div>
        </div>
      </section>

      {/* PERMISSÕES */}
      <section className="py-16 px-6 bg-white">
        <div className="max-w-5xl mx-auto">
          <div className="flex flex-col lg:flex-row gap-10 items-start">
            <div className="flex-1">
              <h2 className="text-2xl font-bold text-[#1c3572] mb-3">Controle granular de equipe</h2>
              <p className="text-[#74788d] leading-relaxed mb-5">
                Cada usuário tem um perfil de permissões independente. O comercial vê só propostas, o financeiro só empenhos, a diretoria vê tudo. Com 4 níveis de cargo e mais de 20 permissões individuais, nenhuma informação acessa quem não devia.
              </p>
              <div className="space-y-2">
                {[
                  { nivel: "ADMIN",        desc: "Acesso total ao sistema",                   cor: DANGER },
                  { nivel: "GERENTE",      desc: "Acesso operacional + configuração parcial",  cor: WARNING },
                  { nivel: "USUÁRIO",      desc: "Módulos permitidos pelo admin",              cor: "#50a5f1" },
                  { nivel: "VISUALIZADOR", desc: "Somente leitura nos módulos permitidos",     cor: SUCCESS },
                ].map(({ nivel, desc, cor }) => (
                  <div key={nivel} className="flex items-center gap-3 text-sm">
                    <span className="w-28 flex-shrink-0 px-2 py-0.5 rounded text-center text-xs font-bold" style={{ background: cor + "20", color: cor }}>{nivel}</span>
                    <span className="text-[#495057]">{desc}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex-1">
              <p className="text-xs font-bold uppercase tracking-widest text-[#74788d] mb-3">Permissões disponíveis</p>
              <div className="flex flex-wrap gap-2">
                {permissoes.map((p) => (
                  <span key={p} className="text-xs px-2.5 py-1 rounded-lg border font-mono" style={{ background: "#e8edf8", color: PRIMARY, borderColor: "#c5d0ea" }}>
                    {p}
                  </span>
                ))}
                <span className="text-xs px-2.5 py-1 rounded-lg border font-mono text-[#74788d] border-[#e2e8f0]">+ mais 8...</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* DIFERENCIAIS TÉCNICOS */}
      <section className="py-16 px-6" style={{ background: `linear-gradient(150deg, ${PRIMARY} 0%, #0f1f4a 100%)` }}>
        <div className="max-w-5xl mx-auto">
          <h2 className="text-2xl font-bold text-white text-center mb-10">Diferenciais técnicos</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {diferenciais.map(({ icon: Icon, titulo, desc }) => (
              <div key={titulo} className="bg-white/10 backdrop-blur rounded-2xl border border-white/10 p-5">
                <div className="h-10 w-10 rounded-xl flex items-center justify-center mb-3" style={{ background: "rgba(255,255,255,0.1)" }}>
                  <Icon className="h-5 w-5 text-white" />
                </div>
                <h3 className="font-bold text-white mb-1 text-sm">{titulo}</h3>
                <p className="text-xs text-blue-200 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* PLANOS */}
      <section className="py-16 px-6 bg-[#f8f9fb]">
        <div className="max-w-5xl mx-auto">
          <h2 className="text-2xl font-bold text-[#1c3572] text-center mb-10">Planos</h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
            {[
              {
                nome: "FREE", preco: "Grátis", sub: "para sempre", highlight: false,
                itens: ["1 usuário", "Até 5 licitações", "Importação com IA", "Dashboard básico"],
                cta: "Criar conta grátis", href: "/signup",
              },
              {
                nome: "PROFESSIONAL", preco: "R$ 197", sub: "/mês", highlight: true,
                itens: ["Até 3 usuários", "Licitações ilimitadas", "Parecer jurídico completo (8 blocos)", "Propostas em PDF oficial", "Alertas automáticos por e-mail", "Suporte prioritário"],
                cta: "Falar com vendas", href: "mailto:comercial@liciteagora.com.br",
              },
              {
                nome: "EMPRESARIAL", preco: "R$ 397", sub: "/mês", highlight: false,
                itens: ["Até 10 usuários", "Tudo do Profissional", "ATAs, empenhos e certidões", "Monitor de chat do pregão", "Relatórios personalizados"],
                cta: "Entrar em contato", href: "mailto:comercial@liciteagora.com.br",
              },
              {
                nome: "PERSONALIZADO", preco: "Sob consulta", sub: "personalizado", highlight: false,
                itens: ["Usuários ilimitados", "Múltiplos CNPJs", "API pública", "White-label", "Integrações personalizadas", "SLA dedicado"],
                cta: "Entrar em contato", href: "mailto:comercial@liciteagora.com.br",
              },
            ].map((p) => (
              <div
                key={p.nome}
                className={`rounded-2xl p-6 flex flex-col gap-5 border ${p.highlight ? "shadow-xl" : "shadow-sm border-[#e2e8f0]"}`}
                style={p.highlight ? { background: `linear-gradient(150deg, ${PRIMARY} 0%, #0f1f4a 100%)`, borderColor: PRIMARY } : { background: "white" }}
              >
                {p.highlight && (
                  <span className="self-start text-xs font-bold uppercase tracking-widest px-3 py-1 rounded-full"
                    style={{ background: "rgba(240,122,10,0.25)", color: "#fbb566" }}>
                    Mais popular
                  </span>
                )}
                <div>
                  <p className={`text-xs font-bold uppercase tracking-widest mb-1 ${p.highlight ? "text-blue-300" : "text-[#74788d]"}`}>{p.nome}</p>
                  <p className={`text-3xl font-black ${p.highlight ? "text-white" : "text-[#1c3572]"}`}>{p.preco}</p>
                  <p className={`text-sm ${p.highlight ? "text-blue-300" : "text-[#74788d]"}`}>{p.sub}</p>
                </div>
                <ul className="space-y-2.5 flex-1">
                  {p.itens.map((item) => (
                    <li key={item} className="flex items-start gap-2 text-sm">
                      <CheckCircle className={`h-4 w-4 flex-shrink-0 mt-0.5 ${p.highlight ? "text-[#fbb566]" : ""}`}
                        style={p.highlight ? {} : { color: SUCCESS }} />
                      <span className={p.highlight ? "text-blue-100" : "text-[#495057]"}>{item}</span>
                    </li>
                  ))}
                </ul>
                <Link
                  href={p.href}
                  className="flex items-center justify-center gap-2 py-3 rounded-xl font-bold text-sm transition-all hover:opacity-90"
                  style={p.highlight
                    ? { background: ACCENT, color: "white" }
                    : { background: "#e8edf8", color: PRIMARY }}
                >
                  {p.cta} <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA FINAL */}
      <section className="py-16 px-6 bg-white text-center">
        <div className="max-w-xl mx-auto">
          <h2 className="text-2xl font-bold text-[#1c3572] mb-3">Pronto para começar?</h2>
          <p className="text-[#74788d] mb-8">Crie sua conta grátis agora. Sem cartão de crédito.</p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/signup"
              className="flex items-center gap-2 px-6 py-3 rounded-xl font-bold text-white hover:scale-105 transition-transform"
              style={{ background: PRIMARY }}
            >
              Criar conta grátis <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="mailto:comercial@liciteagora.com.br"
              className="flex items-center gap-2 px-6 py-3 rounded-xl font-semibold border border-[#e2e8f0] text-[#1c3572] hover:bg-[#f8f9fb] transition-colors"
            >
              Falar com a equipe
            </Link>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="py-6 px-6 bg-[#0f1f4a] text-center">
        <div className="flex justify-center mb-3">
          <Image src="/logo_light.png" alt="LiciteAgora" width={100} height={32} className="object-contain brightness-0 invert opacity-50" />
        </div>
        <p className="text-xs text-blue-300">
          © {new Date().getFullYear()} Controle · Gestão de Licitações Públicas ·{" "}
          <a href="mailto:comercial@liciteagora.com.br" className="hover:text-white transition-colors">comercial@liciteagora.com.br</a>
        </p>
      </footer>

    </div>
  );
}

export default function ApresentacaoPage() {
  return (
    <Suspense>
      <ApresentacaoContent />
    </Suspense>
  );
}

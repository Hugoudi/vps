"use client";

import { useState, useEffect, useRef, type ReactNode, type CSSProperties } from "react";
import Link from "next/link";
import { Space_Grotesk, Newsreader } from "next/font/google";
import PncpDemoSection from "@/components/PncpDemoSection";
import {
  ArrowRight, Check, Menu, X,
  Bell, FileText, Shield, Users, BarChart3,
  Zap, CheckCircle, AlertTriangle, Loader2, Eye,
} from "lucide-react";

const display = Space_Grotesk({ subsets: ["latin"] });
const docSerif = Newsreader({ subsets: ["latin"] });
const DISPLAY = display.style.fontFamily;
const DOCSERIF = docSerif.style.fontFamily;
const MONO = "var(--font-jetbrains-mono), monospace";
const BODY = "var(--font-manrope), system-ui, sans-serif";

// ── Sistema: console de inteligência ──
// HULL é o plano mais claro; atrás dele o abismo.
const ABYSS  = "#020d1c";
const HULL   = "#033872";
const GLASS  = "rgba(255,255,255,0.045)";
const PANEL2 = "#011d3a";
const SIGNAL = "#38d9a9";
const ACTION = "#f07a0a";
const INK    = "#e8ecf4";
const MUTED  = "#9fb0c9";
const PAPER  = "#fdfcf9";
const EDGE   = "rgba(255,255,255,0.12)";

// Dois CTAs, dois destinos: a consulta por CNPJ fica na página; o trial vai para /signup.
// O botão diz o que acontece ao clicar — nunca promete consulta onde abre cadastro.
const CTA_TEXT  = "Ver meu histórico no PNCP";
const CTA_TRIAL = "Começar os 7 dias grátis";
const CTA_SUB   = "7 dias grátis · sem cartão · cancela em 1 clique";

// Eventos de landing — source na raiz, detalhes em data.
function trackLanding(event: string, data?: Record<string, unknown>, email?: string, source = "landing") {
  fetch("/api/funnel/track", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event, stage: "acquisition", source, email, data }),
  }).catch(() => {});
}

function trackCta(position: string, ctaText: string = CTA_TEXT) {
  trackLanding("landing:cta_click", { position, ctaText });
}

function formatCnpj(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 14);
  if (digits.length <= 2) return digits;
  if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  if (digits.length <= 8) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
  if (digits.length <= 12) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

function fmtBRL(v: number | null) {
  if (v == null) return "sigiloso";
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
}

function diasPara(iso: string | null): number | null {
  if (!iso) return null;
  const d = Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000);
  return d >= 0 ? d : null;
}

// ── Motion: entrada escalonada on-scroll + tilt 3D no hover + count-up ──
// Reduced-motion: tudo vira estado final imediato.
function useInView<T extends HTMLElement>(threshold = 0.15) {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setInView(true); return; }
    const obs = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setInView(true); obs.disconnect(); }
    }, { threshold });
    obs.observe(el);
    return () => obs.disconnect();
  }, [threshold]);
  return { ref, inView };
}

function Reveal({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: CSSProperties }) {
  const { ref, inView } = useInView<HTMLDivElement>();
  return (
    <div ref={ref} style={{
      height: "100%", ...style,
      opacity: inView ? 1 : 0,
      transform: inView ? "none" : "translateY(22px)",
      transition: `opacity .55s ease ${delay}ms, transform .7s cubic-bezier(.16,1,.3,1) ${delay}ms`,
    }}>{children}</div>
  );
}

function Tilt({ children, style, max = 8 }: { children: ReactNode; style?: CSSProperties; max?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (e: { clientX: number; clientY: number }) => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.transition = "transform .12s ease-out, box-shadow .3s ease";
    el.style.transform = `perspective(900px) rotateX(${(-py * max).toFixed(2)}deg) rotateY(${(px * max).toFixed(2)}deg) translateY(-4px) scale(1.01)`;
    el.style.boxShadow = "0 24px 50px -18px rgba(0,0,0,0.65), 0 0 0 1px rgba(56,217,169,0.18)";
  };
  const leave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.transition = "transform .55s cubic-bezier(.16,1,.3,1), box-shadow .4s ease";
    el.style.transform = "perspective(900px) rotateX(0deg) rotateY(0deg)";
    el.style.boxShadow = "none";
  };
  return (
    <div ref={ref} style={{ height: "100%", willChange: "transform", transformStyle: "preserve-3d", ...style }}
      onMouseMove={(e) => move(e)} onMouseLeave={leave}>{children}</div>
  );
}

// Loop de linhas aparecendo uma a uma — a animação que faz o mock parecer vivo
function useCycle(count: number, stepMs = 650, holdMs = 2800) {
  const [shown, setShown] = useState(count);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setShown(0);
    let t: ReturnType<typeof setTimeout>;
    const run = (n: number) => {
      setShown(n);
      t = setTimeout(() => run(n >= count ? 0 : n + 1), n >= count ? holdMs : stepMs);
    };
    t = setTimeout(() => run(1), 500);
    return () => clearTimeout(t);
  }, [count, stepMs, holdMs]);
  return shown;
}

function CountUp({ to, fmt, duration = 1400 }: { to: number; fmt: (n: number) => string; duration?: number }) {
  const { ref, inView } = useInView<HTMLSpanElement>();
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!inView) { return; }
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / duration);
      setV(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, to, duration]);
  return <span ref={ref} className="tabular-nums">{fmt(v)}</span>;
}

// ── Números públicos reais (/api/public/stats) — a página nunca inventa ──
interface PublicStats {
  contratosIndexados: number;
  valorTotalMapeado: number;
  orgaosCobertos: number;
  fornecedoresComHistorico: number;
  fornecedoresMeEpp: number;
  segmentosCobertos: number;
  municipiosCobertos: number;
  ufsCobertas: number;
  atasDeRegistro: number;
  empenhos: number;
  orgsAtivas: number;
  signups: number;
}

function usePublicStats() {
  const [stats, setStats] = useState<PublicStats | null>(null);
  useEffect(() => {
    fetch("/api/public/stats")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d && d.contratosIndexados > 0) setStats(d); })
      .catch(() => {});
  }, []);
  return stats;
}

const fmtInt = (n: number) => Math.round(n).toLocaleString("pt-BR");
// pt-BR compacto: 4200000000 → "R$ 4,2 bi" · 38600 → "38,6 mil"
const fmtCompact = (n: number) =>
  n >= 1_000_000_000 ? `R$ ${(n / 1_000_000_000).toFixed(1).replace(".", ",")} bi`
  : n >= 1_000_000   ? `R$ ${(n / 1_000_000).toFixed(0)} mi`
  : n >= 10_000      ? `${(n / 1_000).toFixed(1).replace(".", ",")} mil`
  : fmtInt(n);

const features = [
  { tag: "Alertas",      icon: Bell,      title: "Alertas antes do prazo",         desc: "ATA vencendo, certidão expirando, empenho atrasado — aviso por e-mail e no painel.", stat: "aviso antes do vencimento, não depois" },
  { tag: "Funil",        icon: BarChart3, title: "Pipeline completo",              desc: "Licitações, propostas, ATAs e empenhos num painel único — do primeiro contato ao contrato.", stat: "edital → proposta → ATA → empenho" },
  { tag: "Dados",        icon: Shield,    title: "Saúde do órgão comprador",       desc: "Histórico de pagamento e risco do órgão antes de você entrar no pregão.", statKey: "orgaos" as const, stat: "" },
  { tag: "Automação",    icon: FileText,  title: "Proposta em PDF com um clique",  desc: "Tabela de itens com margem calculada. Documento formal, sem Excel solto.", stat: "margem visível antes do envio" },
  { tag: "Documentação", icon: Check,     title: "Certidões em ordem",             desc: "Carteira digital com a validade de cada documento. Inabilitação por papel vencido vira exceção.", stat: "FGTS · federal · estadual · trabalhista" },
  { tag: "Equipe",       icon: Users,     title: "Multi-usuário",                  desc: "Financeiro vê empenhos, comercial vê propostas. Cada um no seu quadrado.", stat: "até 10 usuários por conta" },
];

const steps = [
  { n: "1", title: "O edital foi publicado", desc: "PNCP, Comprasnet, Licitanet — a máquina já está lendo enquanto você toma café.", stat: "18 portais monitorados" },
  { n: "2", title: "A máquina leu",          desc: "Objeto, prazo, valor, exigências e a cláusula que dá multa — extraídos em segundos.", statKey: "contratos" as const, stat: "" },
  { n: "3", title: "Você decide",            desc: "Parecer na tela, proposta em PDF, acompanhamento até o empenho. No mesmo lugar.", statKey: "valor" as const, stat: "" },
];

// Extração animada — cada linha "resolve" em sequência, em loop contínuo
function ExtractionArtifact() {
  const shown = useCycle(4, 600, 2600);
  const rows: [string, "ok" | "warn"][] = [
    ["objeto", "ok"], ["prazo", "ok"], ["valor est.", "ok"], ["multa · cláusula 9.2", "warn"],
  ];
  return (
    <div className="w-full space-y-1.5">
      {rows.map(([l, tone], i) => (
        <div key={l} className="flex items-center gap-2 rounded px-2.5 py-1.5" style={{
          background: tone === "warn" ? "rgba(240,122,10,0.08)" : "rgba(56,217,169,0.05)",
          border: `1px solid ${tone === "warn" ? "rgba(240,122,10,0.35)" : EDGE}`,
          opacity: i < shown ? 1 : 0,
          transform: i < shown ? "none" : "translateX(-8px)",
          transition: "opacity .35s ease, transform .4s cubic-bezier(.16,1,.3,1)",
        }}>
          {tone === "warn"
            ? <AlertTriangle className="w-3 h-3 shrink-0" style={{ color: ACTION }} />
            : <CheckCircle className="w-3 h-3 shrink-0" style={{ color: SIGNAL }} />}
          <span className="text-[11px]" style={{ color: tone === "warn" ? "#ffc38a" : "#9ee8cf", fontFamily: MONO }}>{l}</span>
        </div>
      ))}
    </div>
  );
}

// O que o usuário vê em cada momento — artefato do produto, não foto de stock
function StepArtifact({ n }: { n: string }) {
  if (n === "1") return (
    <div className="w-full rounded-md px-3.5 py-3" style={{ background: GLASS, border: `1px solid ${EDGE}` }}>
      <div className="flex items-center gap-1.5 mb-1.5">
        <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: SIGNAL }} />
        <span className="text-[10px]" style={{ color: SIGNAL, fontFamily: MONO }}>alerta · agora</span>
      </div>
      <p className="text-[12px] font-medium" style={{ color: INK }}>Pregão Eletrônico 042/2026</p>
      <p className="text-[11px]" style={{ color: MUTED }}>material hospitalar · fecha em 6d</p>
    </div>
  );
  if (n === "2") return <ExtractionArtifact />;
  return (
    <div className="w-full rounded-md px-3.5 py-3" style={{ background: GLASS, border: `1px solid ${EDGE}` }}>
      <p className="text-[10px] mb-1" style={{ color: SIGNAL, fontFamily: MONO }}>parecer</p>
      <p className="text-[14px] font-semibold mb-2" style={{ color: INK }}>vale entrar</p>
      <div className="flex items-center justify-between text-[11px]" style={{ color: MUTED, fontFamily: MONO }}>
        <span>margem 18%</span>
        <span style={{ color: SIGNAL }}>proposta.pdf</span>
      </div>
    </div>
  );
}

// Chat do pregão — mensagens chegam uma a uma como numa sessão real, em loop
function ChatLog() {
  const msgs = [
    { text: "sessão iniciada · 14:00", tone: "sys" },
    { text: "melhor lance · R$ 48.900,00", tone: "sys" },
    { text: "seu lance · R$ 47.500,00", tone: "you" },
    { text: "pregoeiro convocou — documentação em 10 min", tone: "alert" },
    { text: "item 3 encerrado", tone: "sys" },
  ] as const;
  const shown = useCycle(msgs.length, 900, 3400);
  return (
    <div className="px-4 py-4 space-y-2">
      {msgs.map((m, i) => (
        <div key={i} className={`flex ${m.tone === "you" ? "justify-end" : "justify-start"}`} style={{
          opacity: i < shown ? 1 : 0,
          transform: i < shown ? "none" : "translateY(6px)",
          transition: "opacity .3s ease, transform .35s cubic-bezier(.16,1,.3,1)",
        }}>
          <span className="inline-block rounded-md px-3 py-1.5 text-[12px]" style={{
            fontFamily: MONO,
            color: m.tone === "alert" ? "#ffc38a" : m.tone === "you" ? "#9ee8cf" : MUTED,
            background: m.tone === "alert" ? "rgba(240,122,10,0.1)" : m.tone === "you" ? "rgba(56,217,169,0.08)" : "rgba(255,255,255,0.03)",
            border: `1px solid ${m.tone === "alert" ? "rgba(240,122,10,0.4)" : m.tone === "you" ? "rgba(56,217,169,0.3)" : EDGE}`,
          }}>{m.text}</span>
        </div>
      ))}
    </div>
  );
}

// Painel de carteira — o pós-pregão como cockpit (padrão LicitaFlow, dados ilustrativos rotulados)
function CarteiraPanel() {
  const { ref, inView } = useInView<HTMLDivElement>();
  const tiles: [string, string, string][] = [
    ["14", "contratos ativos", INK],
    ["7",  "empenhos a entregar", INK],
    ["2",  "atas vencendo em 30d", ACTION],
    ["3",  "certidões a renovar", ACTION],
    ["R$ 720 mil", "saldo em aberto", INK],
  ];
  return (
    <div ref={ref} className="rounded-md overflow-hidden" style={{ border: `1px solid ${EDGE}`, background: PANEL2 }}>
      <div className="flex items-center justify-between px-4 py-2.5" style={{ borderBottom: `1px solid ${EDGE}`, background: GLASS }}>
        <span className="text-[10px] tracking-wide" style={{ color: MUTED, fontFamily: MONO }}>painel · carteira pós-pregão</span>
        <span className="text-[10px]" style={{ color: MUTED, fontFamily: MONO }}>visão ilustrativa</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-px" style={{ background: EDGE }}>
        {tiles.map(([v, l, c]) => (
          <div key={l} className="px-4 py-4" style={{ background: PANEL2 }}>
            <p className="text-[20px] font-semibold tabular-nums leading-none mb-1" style={{ color: c, fontFamily: MONO }}>{v}</p>
            <p className="text-[11px]" style={{ color: MUTED }}>{l}</p>
          </div>
        ))}
        {/* barra de execução — enche quando entra na viewport */}
        <div className="px-4 py-4 col-span-2 sm:col-span-1" style={{ background: PANEL2 }}>
          <div className="flex items-baseline justify-between mb-1.5">
            <p className="text-[11px]" style={{ color: MUTED }}>execução contrato 014/2025</p>
            <p className="text-[12px] font-semibold tabular-nums" style={{ color: SIGNAL, fontFamily: MONO }}>64%</p>
          </div>
          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.07)" }}>
            <div className="h-full rounded-full" style={{
              width: inView ? "64%" : "0%",
              background: SIGNAL,
              transition: "width 1.2s cubic-bezier(.16,1,.3,1) .3s",
            }} />
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1.5 px-4 py-3 flex-wrap" style={{ borderTop: `1px solid ${EDGE}` }}>
        {["edital", "proposta", "homologação", "contrato", "empenho", "entrega"].map((s, i, a) => (
          <span key={s} className="flex items-center gap-1.5">
            <span className="text-[10px] px-2 py-1 rounded" style={{
              fontFamily: MONO,
              color: i >= 3 ? "#9ee8cf" : MUTED,
              background: i >= 3 ? "rgba(56,217,169,0.07)" : "rgba(255,255,255,0.03)",
              border: `1px solid ${i >= 3 ? "rgba(56,217,169,0.3)" : EDGE}`,
            }}>{s}</span>
            {i < a.length - 1 && <span className="text-[10px]" style={{ color: MUTED }}>→</span>}
          </span>
        ))}
      </div>
    </div>
  );
}

// As dores do pós-venda — o problema antes do produto (padrão LicitaFlow)
const dores = [
  { title: "O edital abriu no portal que ninguém olha",        desc: "Publicado sexta no portal estadual. Segunda, o prazo já está correndo." },
  { title: "O prazo estava numa cláusula no meio do PDF",      desc: "Proposta até 17h de quinta — descoberto quinta às 16h." },
  { title: "A ata venceu e a adesão foi junto",                desc: "Registro de preço expira quieto. Quem não vigia perde a receita recorrente." },
  { title: "O empenho chegou e ninguém viu",                   desc: "Vem por e-mail ou no portal. Sem vínculo com o contrato, a entrega atrasa e a multa vem." },
  { title: "A certidão expirou na semana da habilitação",      desc: "Um papel vencido inabilita meses de preparação." },
  { title: "A operação mora numa planilha e na cabeça de uma pessoa", desc: "Quando ela falta, o histórico vai junto." },
];

// Prova em uma linha — preenchida por /api/public/stats; oculta se indisponível
type StatKey = "contratos" | "valor" | "orgaos" | "fornecedores" | "meEpp" | "segmentos" | "ufsMun" | "atas" | "empenhos" | "clientes";

function resolveStat(stats: PublicStats | null, key: StatKey): { v: number; fmt: (n: number) => string; l: string } | null {
  if (!stats) return null;
  const int = (n: number) => fmtInt(n);
  switch (key) {
    case "contratos":    return stats.contratosIndexados > 0      ? { v: stats.contratosIndexados,        fmt: fmtCompact, l: "contratos do PNCP indexados" } : null;
    case "valor":        return stats.valorTotalMapeado > 0       ? { v: stats.valorTotalMapeado,         fmt: fmtCompact, l: "em valor de contratos mapeados" } : null;
    case "orgaos":       return stats.orgaosCobertos > 0          ? { v: stats.orgaosCobertos,            fmt: int,        l: "órgãos públicos cobertos" } : null;
    case "fornecedores": return stats.fornecedoresComHistorico > 0 ? { v: stats.fornecedoresComHistorico, fmt: int,        l: "fornecedores com histórico" } : null;
    case "meEpp":        return stats.fornecedoresMeEpp > 0       ? { v: stats.fornecedoresMeEpp,         fmt: int,        l: "ME/EPP já vendem ao governo" } : null;
    case "segmentos":    return stats.segmentosCobertos > 0       ? { v: stats.segmentosCobertos,         fmt: int,        l: "segmentos no histórico" } : null;
    case "ufsMun":       return stats.ufsCobertas > 0             ? { v: stats.municipiosCobertos,        fmt: int,        l: `municípios em ${stats.ufsCobertas} UFs` } : null;
    case "atas":         return stats.atasDeRegistro > 0          ? { v: stats.atasDeRegistro,            fmt: int,        l: "atas de registro de preços" } : null;
    case "empenhos":     return stats.empenhos > 0                ? { v: stats.empenhos,                  fmt: int,        l: "empenhos registrados" } : null;
    case "clientes":     return stats.orgsAtivas >= 30            ? { v: stats.orgsAtivas,                fmt: int,        l: "empresas usando agora" } : null;
    default: return null;
  }
}

const provaKeys: StatKey[] = ["contratos", "valor", "orgaos", "fornecedores"];

const portais = [
  { name: "PNCP",              logo: "/portais/pncp.ico" },
  { name: "ComprasNet",        logo: "/portais/comprasnet.ico" },
  { name: "ComprasGov",        logo: "/portais/comprasgov.ico" },
  { name: "ComprasMG",         logo: "/portais/comprasmg.jpg" },
  { name: "BEC/SP",            logo: "/portais/becsp.ico" },
  { name: "BLL",               logo: "/portais/bll.ico" },
  { name: "Licitanet",         logo: "/portais/licitanet.png" },
  { name: "Licitar Digital",   logo: "/portais/licitardigital.png" },
  { name: "Licitações-e BB",   logo: "/portais/licitacoes-e-bb.jpg" },
  { name: "BBmnet",            logo: "/portais/bbmnet.png" },
  { name: "LicitaCon",         logo: "/portais/licitacon.jpg" },
  { name: "Licita Mais Brasil",logo: "/portais/licitamaisbrasil.jpg" },
  { name: "Portal Compras Públicas", logo: "/portais/portalcompraspublicas.jpg" },
  { name: "Procergs",          logo: "/portais/procergs.png" },
  { name: "Publicenter",       logo: "/portais/publicenter.png" },
  { name: "Fiorilli",          logo: "/portais/fiorilli.png" },
  { name: "BR Conectado",      logo: "/portais/brconectado.jpg" },
  { name: "BNC",               logo: "/portais/bnc.jpg" },
];

// "Para quem é" — segmentos como os concorrentes fazem, mas com a nossa entrega
const segmentos = [
  { title: "Quer começar a vender ao governo", desc: "O CNPJ mostra os editais abertos no seu segmento — mesmo sem nunca ter vendido.", statKey: "segmentos" as StatKey },
  { title: "ME / EPP",                       desc: "O parecer lê 287 páginas em 40 segundos. Você compete com quem tem equipe.", statKey: "meEpp" as StatKey },
  { title: "Já vende todo mês",              desc: "Prazo, valor e a cláusula de multa extraídos antes de você decidir o lance.", statKey: "fornecedores" as StatKey },
  { title: "Multiempresas",                  desc: "Mais de um CNPJ na mesma conta — cada empresa com seus editais e alertas.", statKey: "ufsMun" as StatKey },
];

const plans = [
  {
    name: "Profissional", priceMonthly: "197", period: "/mês", badge: "Mais popular",
    sub: "R$ 157/mês no anual",
    desc: "Para quem participa de 3+ licitações por mês",
    cta: CTA_TRIAL, href: "/signup", highlight: true,
    features: ["Até 3 usuários","Busca nos principais portais","Monitor PNCP (palavras-chave ilimitadas)","Leitura de edital com parecer e risco","Montagem de propostas em PDF","Catálogo de preços de mercado","Certidões digitais","Declarações e impugnações automáticas","Alertas por e-mail e no painel","Licitações salvas ilimitadas","Suporte por chat","Onboarding assistido"],
  },
  {
    name: "Empresarial", priceMonthly: "397", period: "/mês", badge: "",
    sub: "R$ 317/mês no anual",
    desc: "Para quem disputa toda semana e precisa do pós-venda",
    cta: "Falar com vendas", href: "mailto:comercial@liciteagora.com.br", highlight: false,
    features: ["Até 10 usuários","Tudo do Profissional","ATAs de Registro de Preço","Empenhos e Contratos","Módulo Financeiro / BI","Mapa de mercado","Benchmark de preços por região","Relatórios personalizados","Monitor de chat do pregão","Suporte prioritário (4h)","Onboarding assistido"],
  },
  {
    name: "Personalizado", priceMonthly: null, period: null, badge: "",
    sub: "Montado por operação — escopo e preço sob consulta",
    desc: "Consultorias e grupos com vários CNPJs",
    cta: "Falar com vendas", href: "mailto:comercial@liciteagora.com.br", highlight: false,
    features: ["Usuários ilimitados","Tudo do Empresarial","CNPJs ilimitados (multi-empresa)","API pública","White-label / logo própria","Prompts personalizados por cliente","SLA dedicado + suporte WhatsApp","Gerente de conta exclusivo","Onboarding assistido"],
  },
];

const comparacao = [
  { hoje: "Procurar o objeto entre 200 páginas",          maquina: "Objeto resumido em quatro linhas" },
  { hoje: "Copiar o prazo de proposta na agenda",         maquina: "Prazo marcado, alerta armado" },
  { hoje: "Ler as cláusulas de multa no fim",             maquina: "Multa apontada antes do lance" },
  { hoje: "Montar a proposta numa planilha solta",        maquina: "Proposta em PDF, margem calculada" },
  { hoje: "Lembrar da certidão depois do vencimento",     maquina: "Certidão vigiada antes de vencer" },
  { hoje: "Segunda-feira, três horas lendo edital",       maquina: "Segunda-feira, quatro minutos decidindo" },
];

const objecoes = [
  {
    q: "Já recebo alerta de edital de outra ferramenta",
    a: "Alerta avisa que o edital existe. Aqui chega o edital lido, com prazo, valor e a cláusula que dá multa.",
  },
  {
    q: "Minha empresa é pequena demais pra isso",
    a: "O plano custa menos que uma hora do seu contador. E lê 287 páginas em 40 segundos.",
  },
  {
    q: "E se a leitura errar?",
    a: "Erra. Por isso o parecer aponta a cláusula e a página — você confere em segundos em vez de reler o edital inteiro.",
  },
  {
    q: "Não tenho tempo de configurar sistema",
    a: "Não tem configuração. O CNPJ diz o que você vende, e o primeiro parecer chega sem você montar nada.",
  },
  {
    q: "Preciso passar cartão pra testar?",
    a: "Não. Sete dias sem cartão — se não servir, você não precisa nem avisar.",
  },
];

// ── Tipos do preview público ──
interface PreviewEdital {
  orgao: string; objeto: string; valorEstimado: number | null;
  dataPublicacao: string | null; dataEncerramento: string | null;
  modalidade: string; uf: string | null; pncpUrl: string;
}
interface PreviewResult {
  cnpj: string;
  razaoSocial: string | null;
  segmento: string | null;
  totalRegistros: number;
  valorTotal: string | null;
  tipos?: { contratos: number; atas: number; empenhos: number; aditivos: number; outros: number };
  anos: number;
  top: { orgao: string; objeto: string; valor: string | null; data: string; tipo: string }[];
  termos: string[];
  editais: { total: number; items: PreviewEdital[] };
}

// ── Ambiente: grid + grain + scanline ──
function Atmosphere() {
  return (
    <>
      <style>{`
        @keyframes scanline {
          0%   { transform: translateY(-15vh); }
          100% { transform: translateY(115vh); }
        }
        @media (prefers-reduced-motion: reduce) { .scanline { display: none; } }
      `}</style>
      <div className="pointer-events-none fixed inset-0" style={{
        backgroundImage: `linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px)`,
        backgroundSize: "72px 72px",
        maskImage: "radial-gradient(ellipse 90% 55% at 50% 0%, black 15%, transparent 100%)",
        WebkitMaskImage: "radial-gradient(ellipse 90% 55% at 50% 0%, black 15%, transparent 100%)",
      }} />
      <div className="pointer-events-none fixed inset-0" style={{
        background: `radial-gradient(ellipse 55% 38% at 50% -8%, rgba(56,217,169,0.08), transparent 70%), radial-gradient(ellipse 40% 30% at 85% 20%, rgba(3,56,114,0.5), transparent 70%)`,
      }} />
      <div className="pointer-events-none fixed inset-0" style={{
        opacity: 0.028,
        backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)'/%3E%3C/svg%3E")`,
      }} />
      <div className="scanline pointer-events-none fixed left-0 right-0 top-0 h-24" style={{
        background: "linear-gradient(to bottom, transparent, rgba(56,217,169,0.04), transparent)",
        animation: "scanline 15s linear infinite",
      }} />
    </>
  );
}

// ── Momento-assinatura: a máquina lendo o edital — take em loop de 13s ──
// Estrutura do take: flicker de projetor (0–0.5s) → cursor varre (0.8–4.6s) →
// campos cristalizam → risco em laranja (5s) → hold → fade → repete.
const TAKE_S = 13;
const pct = (s: number) => `${((s / TAKE_S) * 100).toFixed(2)}%`;

// Marca-texto: escondido até startS, varre em 0.55s, fica até o fade do take
function kfMark(name: string, startS: number) {
  return `@keyframes ${name} {
    0%, ${pct(startS)} { background-size: 0% 100%; }
    ${pct(startS + 0.55)}, 100% { background-size: 100% 100%; }
  }`;
}
// Campo do painel: entra deslizando quando o cursor "lê" a linha
function kfField(name: string, startS: number) {
  return `@keyframes ${name} {
    0%, ${pct(startS)} { opacity: 0; transform: translateX(-8px); }
    ${pct(startS + 0.4)}, 100% { opacity: 1; transform: translateX(0); }
  }`;
}

function EditalExtraction() {
  // Animação só começa quando o browser está ocioso — não bloqueia a 1ª pintura
  const [go, setGo] = useState(false);
  useEffect(() => {
    const ric = (window as any).requestIdleCallback as
      | ((cb: () => void, opts?: { timeout: number }) => number)
      | undefined;
    const cancel = (window as any).cancelIdleCallback as ((id: number) => void) | undefined;
    if (ric) {
      const id = ric(() => setGo(true), { timeout: 1500 });
      return () => cancel?.(id);
    }
    const t = setTimeout(() => setGo(true), 300);
    return () => clearTimeout(t);
  }, []);

  const marks = [
    "Pregão Eletrônico nº 042/2026",
    "material hospitalar — seringas, gazes e luvas descartáveis",
    "R$ 1.240.000,00",
    "17h do dia 14 de outubro de 2026",
    "portal Comprasnet",
  ];
  const fields = [
    { t: "00:00.41", label: "objeto",     value: "Material hospitalar descartável", at: 1.5 },
    { t: "00:01.12", label: "modalidade", value: "Pregão Eletrônico · SRP",         at: 2.2 },
    { t: "00:02.03", label: "prazo",      value: "14/10 · 17h",                     at: 2.9 },
    { t: "00:02.77", label: "valor est.", value: "R$ 1.240.000,00",                 at: 3.6 },
    { t: "00:03.31", label: "habilitação",value: "Certidão FGTS atualizada",        at: 4.3 },
  ];
  const markAt = [1.2, 1.9, 2.6, 3.3, 4.0];
  return (
    <div>
      <style>{`
        /* O take inteiro: entrada com flicker + push-in, hold, fade, escuro */
        @keyframes takeLoop {
          0%    { opacity: 0; transform: scale(1.015); }
          1.5%  { opacity: 0.35; }
          3%    { opacity: 0.9; }
          4.2%  { opacity: 0.55; }
          6%    { opacity: 1; transform: scale(1.002); }
          12%   { transform: scale(1); }
          80%   { opacity: 1; }
          89%   { opacity: 0; }
          100%  { opacity: 0; transform: scale(1); }
        }
        /* Cursor de leitura percorre o documento durante a varredura */
        @keyframes readCursorLoop {
          0%, 6%   { top: 22%; opacity: 0; }
          8%       { opacity: 1; }
          36%      { top: 82%; opacity: 1; }
          40%, 100%{ top: 82%; opacity: 0; }
        }
        /* Flash discreto quando o risco aparece */
        @keyframes riskFlash {
          0%, 38%  { box-shadow: 0 0 0 rgba(240,122,10,0); }
          40%      { box-shadow: 0 0 24px rgba(240,122,10,0.35); }
          46%, 100%{ box-shadow: 0 0 0 rgba(240,122,10,0); }
        }
        /* Barra de progresso do take — a "timeline" do filme */
        @keyframes filmProgress {
          0%   { transform: scaleX(0); }
          89%  { transform: scaleX(1); }
          100% { transform: scaleX(1); opacity: 0; }
        }
        ${marks.map((_, i) => kfMark(`mkIn${i}`, markAt[i])).join("\n")}
        ${fields.map((f, i) => kfField(`fdIn${i}`, f.at)).join("\n")}
        ${kfField("fdInRisk", 5.0)}
        .ed-take   { animation: takeLoop ${TAKE_S}s linear infinite; transform-origin: 50% 40%; }
        .ed-cursor { animation: readCursorLoop ${TAKE_S}s linear infinite; }
        .ed-mark {
          background-image: linear-gradient(rgba(56,217,169,0.28), rgba(56,217,169,0.28));
          background-repeat: no-repeat;
          background-size: 0% 100%;
          padding: 0 1px;
        }
        .ed-field { opacity: 0; }
        .ed-risk  { animation: riskFlash ${TAKE_S}s linear infinite; }
        .ed-progress { animation: filmProgress ${TAKE_S}s linear infinite; transform-origin: left; }
        /* Estado parado (pré-idle): mostra o quadro final sem animar */
        .ed-idle .ed-mark { background-size: 100% 100% !important; }
        .ed-idle .ed-field { opacity: 1 !important; transform: none !important; animation: none !important; }
        .ed-idle .ed-cursor { display: none; }
        .ed-idle .ed-progress { transform: scaleX(1); animation: none !important; }
        /* backdrop-blur custa caro no mobile — só a partir de sm: */
        @media (max-width: 639px) {
          .ed-risk { backdrop-filter: none; -webkit-backdrop-filter: none; }
        }
        @media (prefers-reduced-motion: reduce) {
          .ed-take, .ed-cursor, .ed-risk, .ed-progress { animation: none; }
          .ed-mark { background-size: 100% 100%; }
          .ed-field { opacity: 1; transform: none; }
          .ed-cursor { display: none; }
          .ed-progress { transform: scaleX(1); }
        }
      `}</style>

      <div className={go ? "" : "ed-idle"}>
      <div className="ed-take">
        <div className="relative rounded-md overflow-hidden" style={{
          background: PAPER,
          boxShadow: "0 40px 90px -28px rgba(0,0,0,0.7), 0 0 0 1px rgba(255,255,255,0.08), 0 0 60px -20px rgba(56,217,169,0.12)",
        }}>
          <div className="px-5 py-2.5 flex items-center justify-between" style={{ borderBottom: "1px solid #e6e2d6", background: "#f4f1e8" }}>
            <span className="text-[11px]" style={{ color: "#8a8578", fontFamily: MONO }}>edital_042_2026.pdf</span>
            <span className="text-[11px]" style={{ color: "#8a8578", fontFamily: MONO }}>pág. 1/287</span>
          </div>
          <div className="relative px-6 py-6" style={{ fontFamily: DOCSERIF }}>
            <div className="ed-cursor absolute left-4 right-4 h-[3px] rounded" style={{ background: "rgba(56,217,169,0.5)", boxShadow: "0 0 12px rgba(56,217,169,0.5)" }} />
            <p className="text-center text-[11px] leading-snug mb-0.5" style={{ color: "#8a8578" }}>PREFEITURA MUNICIPAL DE JUNDIAÍ</p>
            <p className="text-center text-[11px] leading-snug mb-4" style={{ color: "#8a8578" }}>Secretaria de Licitações e Contratos</p>
            <p className="text-[13px] leading-[1.8] text-justify" style={{ color: "#2a2a26" }}>
              Torna público que realizará licitação na modalidade{" "}
              <mark className="ed-mark" style={{ animation: `mkIn0 ${TAKE_S}s linear infinite`, backgroundColor: "transparent" }}>{marks[0]}</mark>,
              para registro de preços de{" "}
              <mark className="ed-mark" style={{ animation: `mkIn1 ${TAKE_S}s linear infinite`, backgroundColor: "transparent" }}>{marks[1]}</mark>,
              valor estimado de{" "}
              <mark className="ed-mark" style={{ animation: `mkIn2 ${TAKE_S}s linear infinite`, backgroundColor: "transparent" }}>{marks[2]}</mark>.
              Propostas até às{" "}
              <mark className="ed-mark" style={{ animation: `mkIn3 ${TAKE_S}s linear infinite`, backgroundColor: "transparent" }}>{marks[3]}</mark>,
              pelo{" "}
              <mark className="ed-mark" style={{ animation: `mkIn4 ${TAKE_S}s linear infinite`, backgroundColor: "transparent" }}>{marks[4]}</mark>,
              na forma da Lei nº 14.133/2021. A habilitação exige certidão de
              regularidade do FGTS atualizada. Cláusula 12.3 — em caso de inexecução,
              multa de 20% sobre o valor total do contrato.
            </p>
          </div>
        </div>

        <div className="ed-risk rounded-md mt-3 px-5 py-4" style={{
          background: GLASS,
          border: `1px solid ${EDGE}`,
          backdropFilter: "blur(14px)",
          WebkitBackdropFilter: "blur(14px)",
        }}>
          <div className="flex items-center gap-2 mb-3">
            <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: SIGNAL }} />
            <span className="text-[11px]" style={{ color: MUTED, fontFamily: MONO }}>lendo edital_042_2026.pdf</span>
            <span className="ml-auto text-[11px] font-semibold px-2 py-0.5 rounded" style={{ background: "rgba(56,217,169,0.14)", color: SIGNAL }}>apto</span>
          </div>
          <div className="space-y-1.5">
            {fields.map((f, i) => (
              <div key={f.label} className="ed-field flex items-baseline gap-3 text-[12px]" style={{ animation: `fdIn${i} ${TAKE_S}s linear infinite` }}>
                <span className="w-16 shrink-0 tabular-nums" style={{ color: "rgba(56,217,169,0.6)", fontFamily: MONO }}>{f.t}</span>
                <span className="w-20 shrink-0" style={{ color: MUTED, fontFamily: MONO }}>{f.label}</span>
                <span className="font-medium" style={{ color: INK }}>{f.value}</span>
              </div>
            ))}
            <div className="ed-field flex items-baseline gap-3 text-[12px] pt-2 mt-1" style={{ animation: `fdInRisk ${TAKE_S}s linear infinite`, borderTop: `1px solid ${EDGE}` }}>
              <span className="w-16 shrink-0 tabular-nums" style={{ color: "rgba(240,122,10,0.7)", fontFamily: MONO }}>00:03.85</span>
              <span className="w-20 shrink-0" style={{ color: MUTED, fontFamily: MONO }}>risco</span>
              <span className="font-medium" style={{ color: ACTION }}>cláusula 12.3 — multa de 20% sobre o valor total</span>
            </div>
          </div>
        </div>

        {/* Timeline do take — progresso do "filme" */}
        <div className="mt-2 flex items-center gap-3">
          <span className="text-[10px] tabular-nums shrink-0" style={{ color: "rgba(159,176,201,0.6)", fontFamily: MONO }}>take 01</span>
          <div className="flex-1 h-px overflow-hidden" style={{ background: "rgba(255,255,255,0.08)" }}>
            <div className="ed-progress h-px" style={{ background: SIGNAL }} />
          </div>
          <span className="text-[10px] tabular-nums shrink-0" style={{ color: "rgba(159,176,201,0.6)", fontFamily: MONO }}>repete</span>
        </div>
      </div>
      </div>
    </div>
  );
}

// ── Captura de lead no resultado do CNPJ: recebe por e-mail o que está
// desfocado na tela. Cria a sequência landing_recovery e, se a API devolve
// um link /convite, troca o CTA do resultado para o fluxo passwordless. ──
function LeadCapture({ cnpj, termos, editaisCount, onConvite }: {
  cnpj: string; termos: string[]; editaisCount: number;
  onConvite: (url: string) => void;
}) {
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (done) {
    return <p className="text-[12px] mt-3" style={{ color: SIGNAL }}>Registrado. A lista completa chega no seu e-mail, com o link para abrir a conta.</p>;
  }
  return (
    <div className="mt-3">
      <p className="text-[12px] mb-2" style={{ color: MUTED }}>Prefere receber a lista completa por e-mail?</p>
      <div className="flex gap-2">
        <label htmlFor="lead-email" className="sr-only">Seu e-mail</label>
        <input
          id="lead-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="seu@empresa.com.br"
          className="flex-1 min-w-0 h-9 px-3 rounded-md text-[13px] bg-transparent outline-none focus-visible:ring-1"
          style={{ border: `1px solid ${EDGE}`, color: INK }}
        />
        <button
          type="button"
          onClick={async () => {
            const clean = email.trim();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) { setErr("Informe um e-mail válido."); return; }
            setErr(null);
            trackLanding("landing:lead_captured", { cnpj, termos, editaisCount }, clean, "landing_cnpj");
            try {
              const res = await fetch("/api/public/lead", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: clean, cnpj, termos, origem: "landing_cnpj" }),
              });
              const json = await res.json().catch(() => ({}));
              if (res.ok && json.convite) onConvite(json.convite);
              else if (!res.ok) setErr(json.error ?? "Não conseguimos registrar agora. Tente em 1 minuto.");
            } catch { /* tracking já foi — não bloqueia o fluxo */ }
            setDone(true);
          }}
          className="h-9 px-4 rounded-md text-[12px] font-bold text-white transition-opacity hover:opacity-90 shrink-0"
          style={{ background: ACTION }}
        >
          Receber lista
        </button>
      </div>
      {err && <p className="text-[11px] mt-1.5" role="alert" style={{ color: "#ff9d94" }}>{err}</p>}
    </div>
  );
}

// ── Micro-conversão #1: consulta por CNPJ ──
function CnpjLookup({ position }: { position: "hero" | "final" | "troca" }) {
  const [cnpj, setCnpj] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error" | "ratelimit">("idle");
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [result, setResult] = useState<PreviewResult | null>(null);
  const [needTermo, setNeedTermo] = useState(false);
  const [termo, setTermo] = useState("");
  const [convite, setConvite] = useState<string | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  async function consultar(termoOverride?: string) {
    const digits = cnpj.replace(/\D/g, "");
    if (digits.length !== 14) {
      setErrMsg("CNPJ precisa ter 14 dígitos.");
      return;
    }
    setErrMsg(null);
    setStatus("loading");
    try {
      const qs = `cnpj=${digits}${termoOverride ? `&termo=${encodeURIComponent(termoOverride)}` : ""}`;
      const res = await fetch(`/api/public/cnpj-preview?${qs}`);
      const json = await res.json();
      if (res.status === 429) { setStatus("ratelimit"); setErrMsg(json.error); return; }
      if (!res.ok) { setStatus("error"); setErrMsg(json.error ?? "Não conseguimos consultar o PNCP agora. Tente em 1 minuto."); return; }
      const r = json as PreviewResult;
      setResult(r);
      setNeedTermo(r.totalRegistros === 0 && !termoOverride);
      setStatus("done");
      trackLanding("landing:cnpj_submitted", { cnpj: digits, hasContracts: r.totalRegistros > 0, editaisCount: r.editais.total });
      // cnpj_result_viewed dispara quando o painel renderiza
      requestAnimationFrame(() => trackLanding("landing:cnpj_result_viewed", { cnpj: digits, totalRegistros: r.totalRegistros }));
    } catch {
      setStatus("error");
      setErrMsg("Não conseguimos consultar o PNCP agora. Tente em 1 minuto.");
    }
  }

  // Com e-mail capturado, o convite passwordless substitui o /signup
  const signupHref = convite
    ?? (result ? `/signup?cnpj=${result.cnpj.replace(/\D/g, "")}&from=landing_cnpj` : "/signup?from=landing_cnpj");

  return (
    <div>
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1 min-w-0">
          <label htmlFor={`cnpj-${position}`} className="sr-only">CNPJ da sua empresa</label>
          <input
            id={`cnpj-${position}`}
            inputMode="numeric"
            value={cnpj}
            onChange={(e) => setCnpj(formatCnpj(e.target.value))}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); consultar(); } }}
            placeholder="Digite o CNPJ da sua empresa"
            className="w-full h-12 px-4 rounded-md text-[15px] bg-transparent outline-none focus-visible:ring-2"
            style={{ border: `1px solid ${EDGE}`, color: INK, fontFamily: MONO, caretColor: SIGNAL }}
          />
        </div>
        <button
          type="button"
          onClick={() => { trackCta(position); consultar(); }}
          disabled={status === "loading"}
          className="h-12 px-6 rounded-md font-bold text-[14px] text-white transition-opacity hover:opacity-90 disabled:opacity-60 shrink-0 inline-flex items-center justify-center gap-2"
          style={{ background: ACTION, boxShadow: "0 8px 28px -8px rgba(240,122,10,0.55)" }}
        >
          {status === "loading" ? <><Loader2 className="w-4 h-4 animate-spin" /> Consultando o PNCP...</> : CTA_TEXT}
        </button>
      </div>
      <p className="mt-3 text-[12px]" style={{ color: MUTED }}>Sem e-mail, sem senha, sem cadastro — a consulta é pública.</p>
      <div aria-live="polite">
        {errMsg && (
          <p className="mt-3 text-[13px] flex items-center gap-2" role="alert" style={{ color: "#ff9d94" }}>
            {errMsg}
            {status === "error" && (
              <button onClick={() => consultar()} className="underline font-semibold" style={{ color: INK }}>Tentar novamente</button>
            )}
          </p>
        )}
      </div>

      {/* Resultado — a empresa dentro do sistema */}
      {status === "done" && result && (
        <div ref={resultRef} className="mt-6 rounded-md overflow-hidden text-left" style={{ background: GLASS, border: `1px solid ${EDGE}`, backdropFilter: "blur(14px)", WebkitBackdropFilter: "blur(14px)" }}>
          <div className="px-5 py-3 flex items-center gap-2" style={{ borderBottom: `1px solid ${EDGE}` }}>
            <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: SIGNAL }} />
            <span className="text-[11px]" style={{ color: MUTED, fontFamily: MONO }}>consulta pública · PNCP + Receita</span>
            <span className="ml-auto text-[11px] tabular-nums" style={{ color: MUTED, fontFamily: MONO }}>{result.cnpj}</span>
          </div>
          <div className="px-5 py-4">
            {result.totalRegistros > 0 ? (
              <>
                <p className="text-[15px] leading-relaxed mb-3" style={{ color: INK }}>
                  {result.razaoSocial ? <span className="font-semibold">{result.razaoSocial} </span> : "Este CNPJ "}
                  tem <span className="font-semibold" style={{ color: SIGNAL }}>{result.totalRegistros} registros</span> no PNCP
                  {result.valorTotal && <> — <span className="font-semibold" style={{ color: SIGNAL }}>{result.valorTotal}</span></>}
                  {result.anos > 0 && <> em {result.anos} {result.anos === 1 ? "ano" : "anos"}</>}.
                </p>
                {result.tipos && (
                  <div className="flex flex-wrap gap-1.5 mb-4">
                    {result.tipos.contratos > 0 && (
                      <span className="text-[10px] px-2.5 py-1 rounded-full tabular-nums" style={{ fontFamily: MONO, color: "#9ee8cf", background: "rgba(56,217,169,0.08)", border: "1px solid rgba(56,217,169,0.25)" }}>
                        {result.tipos.contratos} {result.tipos.contratos === 1 ? "contrato" : "contratos"}
                      </span>
                    )}
                    {result.tipos.atas > 0 && (
                      <span className="text-[10px] px-2.5 py-1 rounded-full tabular-nums" style={{ fontFamily: MONO, color: "#9ee8cf", background: "rgba(56,217,169,0.08)", border: "1px solid rgba(56,217,169,0.25)" }}>
                        {result.tipos.atas} {result.tipos.atas === 1 ? "ata de registro" : "atas de registro"}
                      </span>
                    )}
                    {result.tipos.empenhos > 0 && (
                      <span className="text-[10px] px-2.5 py-1 rounded-full tabular-nums" style={{ fontFamily: MONO, color: "#ffc38a", background: "rgba(240,122,10,0.08)", border: "1px solid rgba(240,122,10,0.3)" }}>
                        {result.tipos.empenhos} {result.tipos.empenhos === 1 ? "empenho" : "empenhos"}
                      </span>
                    )}
                    {result.tipos.outros > 0 && (
                      <span className="text-[10px] px-2.5 py-1 rounded-full tabular-nums" style={{ fontFamily: MONO, color: MUTED, background: "rgba(255,255,255,0.04)", border: `1px solid ${EDGE}` }}>
                        {result.tipos.outros} {result.tipos.outros === 1 ? "outro" : "outros"}
                      </span>
                    )}
                  </div>
                )}
                <div className="space-y-2 mb-5">
                  {result.top.map((c, i) => {
                    const tl = (c.tipo ?? "").toLowerCase();
                    const tag = tl.includes("ata") ? "ata" : tl.includes("empenho") ? "empenho" : "contrato";
                    return (
                      <Link
                        key={i}
                        href={signupHref}
                        onClick={() => trackLanding("landing:item_click", { tipo: tag, orgao: c.orgao })}
                        title={`Ver ${tag} completo — crie sua conta grátis`}
                        className="group flex items-baseline gap-3 text-[12px] rounded px-1.5 -mx-1.5 py-1 transition-colors hover:bg-white/5"
                      >
                        <span className="w-14 shrink-0 tabular-nums" style={{ color: MUTED, fontFamily: MONO }}>{new Date(c.data).getFullYear()}</span>
                        <span className="shrink-0 text-[9px] px-1.5 py-0.5 rounded" style={{ fontFamily: MONO, color: tag === "empenho" ? "#ffc38a" : "#9ee8cf", background: tag === "empenho" ? "rgba(240,122,10,0.08)" : "rgba(56,217,169,0.07)" }}>{tag}</span>
                        <span className="flex-1 min-w-0 truncate" style={{ color: INK }}>{c.orgao} — {c.objeto}</span>
                        <span className="shrink-0 tabular-nums font-medium" style={{ color: SIGNAL, fontFamily: MONO }}>{c.valor ?? "—"}</span>
                        <Eye className="w-3.5 h-3.5 shrink-0 opacity-50 group-hover:opacity-100 transition-opacity" style={{ color: ACTION }} />
                      </Link>
                    );
                  })}
                </div>
              </>
            ) : (
              <p className="text-[15px] leading-relaxed mb-4" style={{ color: INK }}>
                {result.razaoSocial
                  ? <><span className="font-semibold">{result.razaoSocial}</span> ainda não tem contrato registrado no PNCP.</>
                  : "Nenhum contrato público em nome deste CNPJ ainda."}
                {result.segmento && <span className="block text-[12px] mt-1" style={{ color: MUTED, fontFamily: MONO }}>{result.segmento}</span>}
                {result.editais.total > 0
                  ? <> Há <span className="font-semibold" style={{ color: SIGNAL }}>{result.editais.total} editais abertos</span> agora no seu segmento — comece por eles.</>
                  : " Diga o que sua empresa vende para acharmos seus editais."}
              </p>
            )}

            {needTermo && result.editais.total === 0 && (
              <div className="flex gap-2 mb-4">
                <label htmlFor={`termo-${position}`} className="sr-only">O que sua empresa vende</label>
                <input
                  id={`termo-${position}`}
                  value={termo}
                  onChange={(e) => setTermo(e.target.value)}
                  placeholder="ex.: material de escritório, limpeza, uniformes"
                  className="flex-1 min-w-0 h-10 px-3 rounded-md text-[13px] bg-transparent outline-none focus-visible:ring-2"
                  style={{ border: `1px solid ${EDGE}`, color: INK }}
                />
                <button
                  type="button"
                  onClick={() => termo.trim().length >= 2 && consultar(termo.trim())}
                  className="h-10 px-4 rounded-md text-[12px] font-bold text-white transition-opacity hover:opacity-90 shrink-0"
                  style={{ background: ACTION }}
                >
                  Buscar editais
                </button>
              </div>
            )}

            {/* Editais abertos: 1 visível, resto desfocado atrás do CTA */}
            {result.editais.total > 0 && (
              <div>
                <p className="text-[12px] mb-3" style={{ color: MUTED, fontFamily: MONO }}>
                  {result.editais.total} {result.editais.total === 1 ? "edital aberto" : "editais abertos"} agora no seu segmento
                </p>
                {result.editais.items.slice(0, 1).map((e, i) => (
                  <Link
                    key={i}
                    href={signupHref}
                    onClick={() => trackLanding("landing:item_click", { tipo: "edital", orgao: e.orgao })}
                    title="Ver edital completo e o parecer — crie sua conta grátis"
                    className="group block rounded-md px-4 py-3 mb-2 transition-colors hover:border-[rgba(240,122,10,0.5)]"
                    style={{ border: `1px solid ${EDGE}`, background: PANEL2 }}
                  >
                    <div className="flex items-baseline gap-3">
                      <span className="text-[11px] shrink-0" style={{ color: SIGNAL, fontFamily: MONO }}>{e.modalidade.toLowerCase()}</span>
                      <Eye className="w-3.5 h-3.5 shrink-0 self-center opacity-50 group-hover:opacity-100 transition-opacity" style={{ color: ACTION }} />
                      {diasPara(e.dataEncerramento) != null && (
                        <span className="text-[11px] tabular-nums ml-auto shrink-0" style={{ color: ACTION, fontFamily: MONO }}>
                          fecha em {diasPara(e.dataEncerramento)}d
                        </span>
                      )}
                    </div>
                    <p className="text-[13px] font-medium mt-1.5 leading-snug" style={{ color: INK }}>{e.objeto}</p>
                    <p className="text-[11px] mt-1" style={{ color: MUTED }}>
                      {e.orgao}{e.uf ? ` · ${e.uf}` : ""}{e.valorEstimado ? ` · ${fmtBRL(e.valorEstimado)}` : ""}
                    </p>
                  </Link>
                ))}
                {result.editais.total > 1 && (
                  <div className="relative">
                    <div aria-hidden="true" className="space-y-2 select-none" style={{ filter: "blur(5px)", pointerEvents: "none" }}>
                      {result.editais.items.slice(1, 4).map((e, i) => (
                        <div key={i} className="rounded-md px-4 py-3" style={{ border: `1px solid ${EDGE}`, background: PANEL2 }}>
                          <p className="text-[13px] font-medium leading-snug" style={{ color: INK }}>{e.objeto}</p>
                          <p className="text-[11px] mt-1" style={{ color: MUTED }}>{e.orgao} · {e.modalidade}</p>
                        </div>
                      ))}
                    </div>
                    <div className="absolute inset-0 flex items-center justify-center">
                      <Link
                        href={signupHref}
                        onClick={() => trackCta("cnpj_result")}
                        className="inline-flex items-center gap-2 px-6 py-3 rounded-md font-bold text-[13px] text-white transition-opacity hover:opacity-90"
                        style={{ background: ACTION, boxShadow: "0 12px 32px -8px rgba(240,122,10,0.6)" }}
                      >
                        Ver os {result.editais.total - 1} editais e o parecer de risco — grátis <ArrowRight className="w-4 h-4" />
                      </Link>
                    </div>
                  </div>
                )}
                {result.editais.total === 1 && (
                  <Link
                    href={signupHref}
                    onClick={() => trackCta("cnpj_result")}
                    className="mt-3 inline-flex items-center gap-2 px-5 py-2.5 rounded-md font-bold text-[13px] text-white transition-opacity hover:opacity-90"
                    style={{ background: ACTION }}
                  >
                    Ver o parecer de risco deste edital — grátis <ArrowRight className="w-4 h-4" />
                  </Link>
                )}
              </div>
            )}

            <LeadCapture
              cnpj={result.cnpj.replace(/\D/g, "")}
              termos={result.termos}
              editaisCount={result.editais.total}
              onConvite={setConvite}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ── Parecer real — a feature grande da grade assimétrica ──
function ParecerReal() {
  return (
    <div className="rounded-md overflow-hidden" style={{ background: GLASS, border: `1px solid ${EDGE}`, backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)" }}>
      <div className="px-5 py-3 flex items-center gap-3" style={{ borderBottom: `1px solid ${EDGE}` }}>
        <Zap className="w-4 h-4" style={{ color: SIGNAL }} />
        <span className="text-[12px] font-semibold" style={{ color: INK }}>Parecer do edital</span>
        <span className="ml-auto text-[11px] font-semibold px-2 py-0.5 rounded" style={{ background: "rgba(56,217,169,0.14)", color: SIGNAL }}>participar com ressalva</span>
      </div>
      <div className="p-5">
        <p className="text-[14px] leading-relaxed mb-5" style={{ color: INK }}>
          Pregão compatível com o seu CNAE. Propostas até <span className="font-semibold">14/10 às 17h</span> —{" "}
          sobram 11 dias. Exige FGTS atualizado e amostra física no dia da sessão.{" "}
          <span style={{ color: ACTION }}>Atenção: cláusula 12.3 prevê multa de 20% por
          inexecução</span> — embuta esse risco no preço antes de dar o lance.{" "}
          <span style={{ color: SIGNAL }}>Recomendação: participar, com margem de segurança de 8%.</span>
        </p>
        <div className="grid grid-cols-2 gap-px rounded-md overflow-hidden" style={{ background: EDGE }}>
          {["Objeto e escopo","Habilitação jurídica","Qualificação técnica","Docs fiscais","Riscos e penalidades","Checklist final"].map((m, i) => (
            <div key={m} className="flex items-center gap-2 px-3 py-2.5 text-[12px]" style={{ background: PANEL2 }}>
              <CheckCircle className="w-3.5 h-3.5 shrink-0" style={{ color: i === 4 ? ACTION : SIGNAL }} />
              <span style={{ color: MUTED }}>{m}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const h = () => setScrolled(window.scrollY > 10);
    window.addEventListener("scroll", h);
    return () => window.removeEventListener("scroll", h);
  }, []);
  return (
    <nav className="sticky top-0 z-50 transition-shadow" style={{ background: HULL, borderBottom: `1px solid ${scrolled ? "transparent" : "rgba(255,255,255,0.12)"}`, boxShadow: scrolled ? "0 8px 24px rgba(0,0,0,0.3)" : "none" }}>
      <div className="max-w-6xl mx-auto px-6 h-[68px] flex items-center justify-between">
        <img src="/logo_oficial.png" alt="LiciteAgora" className="h-11 md:h-12 w-auto object-contain" />
        <div className="hidden md:flex items-center gap-8 text-[13px] font-medium" style={{ color: MUTED }}>
          <a href="#funcionalidades" className="hover:text-white transition-colors">Funcionalidades</a>
          <a href="#como-funciona"   className="hover:text-white transition-colors">Como funciona</a>
          <a href="#preco"           className="hover:text-white transition-colors">Planos</a>
        </div>
        <div className="hidden md:flex items-center gap-5">
          <Link href="/login" className="text-[13px] font-semibold transition-colors hover:text-white" style={{ color: MUTED }}>Entrar</Link>
          <Link href="/signup" onClick={() => trackCta("nav", CTA_TRIAL)} className="text-[13px] font-bold px-4 py-2 rounded-md text-white transition-opacity hover:opacity-90 whitespace-nowrap" style={{ background: ACTION }}>{CTA_TRIAL}</Link>
        </div>
        <button className="md:hidden p-2 rounded-md focus:outline-none focus-visible:ring-2" style={{ color: INK }} onClick={() => setOpen(!open)} aria-label="Menu">{open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}</button>
      </div>
      {open && (
        <div className="md:hidden px-6 py-4 flex flex-col gap-4" style={{ background: HULL, borderTop: "1px solid rgba(255,255,255,0.12)" }}>
          <a href="#funcionalidades" className="text-sm font-medium" style={{ color: INK }} onClick={() => setOpen(false)}>Funcionalidades</a>
          <a href="#como-funciona"   className="text-sm font-medium" style={{ color: INK }} onClick={() => setOpen(false)}>Como funciona</a>
          <a href="#preco"           className="text-sm font-medium" style={{ color: INK }} onClick={() => setOpen(false)}>Planos</a>
          <Link href="/login"  className="text-sm font-semibold" style={{ color: INK }}>Entrar</Link>
          <Link href="/signup" onClick={() => trackCta("nav", CTA_TRIAL)} className="text-sm font-bold px-4 py-2.5 rounded-md text-center text-white" style={{ background: ACTION }}>{CTA_TRIAL}</Link>
        </div>
      )}
    </nav>
  );
}

export default function LandingPage() {
  const year = new Date().getFullYear();
  const bfActive = new Date() <= new Date(year, 10, 30, 23, 59, 59, 999);
  const precoRef = useRef<HTMLElement>(null);
  const precoTracked = useRef(false);
  const stats = usePublicStats();
  // stat resolvido por chave; null = sem número real → a linha não renderiza
  const dynStat = (key: StatKey): string | null => {
    const r = resolveStat(stats, key);
    if (!r) return null;
    return `${r.fmt(r.v)} ${r.l}`;
  };

  useEffect(() => {
    // CSS de proteção: bloqueia impressão e drag de imagens
    const style = document.createElement("style");
    style.textContent = `@media print { body { display: none !important; } } img { -webkit-user-drag: none; user-drag: none; }`;
    document.head.appendChild(style);
    const noContext = (e: MouseEvent) => e.preventDefault();
    const noShortcuts = (e: KeyboardEvent) => {
      const blocked =
        (e.ctrlKey && ["u", "s", "p"].includes(e.key.toLowerCase())) ||
        (e.ctrlKey && e.shiftKey && ["i", "j", "c"].includes(e.key.toLowerCase())) ||
        e.key === "F12" ||
        e.key === "PrintScreen";
      if (blocked) e.preventDefault();
    };
    document.addEventListener("contextmenu", noContext);
    document.addEventListener("keydown", noShortcuts);
    return () => {
      document.removeEventListener("contextmenu", noContext);
      document.removeEventListener("keydown", noShortcuts);
    };
  }, []);

  // pricing_viewed — uma vez, quando a seção entra na viewport
  useEffect(() => {
    const el = precoRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !precoTracked.current) {
        precoTracked.current = true;
        trackLanding("landing:pricing_viewed");
        obs.disconnect();
      }
    }, { threshold: 0.3 });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div className="min-h-screen antialiased" style={{ fontFamily: BODY, background: ABYSS, color: INK, userSelect: "none", WebkitUserSelect: "none" }}>
      <Atmosphere />
      <Navbar />

      {bfActive && (
        <Link href="/checkout/empresarial?period=monthly" onClick={() => trackLanding("landing:bf_banner_click")} className="block relative z-20">
          <div className="px-6 py-3 text-center" style={{ background: "linear-gradient(90deg,#0a0a0a,#1a1500,#0a0a0a)", borderBottom: `1px solid rgba(255,213,79,0.35)` }}>
            <span className="text-[13px] font-bold" style={{ color: "#ffd54f", fontFamily: MONO }}>
              BLACK FRIDAY · Empresarial completo: de <span className="line-through opacity-70">R$ 397</span> por <span className="text-base">R$ 97/mês</span> ou R$ 780/ano — só até 30/11 →
            </span>
          </div>
        </Link>
      )}

      {/* 1 · HERO — a máquina lendo + consulta por CNPJ */}
      <section className="relative px-6 pt-14 pb-16 lg:pt-20 lg:pb-24">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-[1fr_1.05fr] gap-14 lg:gap-16 items-center">
          <div>
            <p className="inline-flex items-center gap-2 text-[11px] px-3 py-1.5 rounded-full mb-6" style={{ border: `1px solid ${EDGE}`, color: MUTED, fontFamily: MONO, background: GLASS }}>
              <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: SIGNAL }} />
              {stats && stats.valorTotalMapeado > 0
                ? `${fmtCompact(stats.valorTotalMapeado)} em contratos públicos indexados`
                : "contratos públicos do PNCP indexados"}
            </p>
            <h1 className="text-[2.5rem] sm:text-6xl lg:text-[4.2rem] font-medium leading-[1.05] mb-6" style={{ color: INK, fontFamily: DISPLAY, letterSpacing: "-0.02em" }}>
              Seu CNPJ guarda um histórico de vendas que você nunca viu.
            </h1>
            <p className="text-[17px] leading-relaxed max-w-lg mb-8" style={{ color: MUTED }}>
              Digite o CNPJ. Seus contratos no PNCP e os editais abertos do seu
              segmento aparecem na tela — com prazo, valor e o risco de cada um.
            </p>
            <CnpjLookup position="hero" />
          </div>
          <EditalExtraction />
        </div>
      </section>

      {/* 2 · Prova em uma linha — números reais do /api/public/stats */}
      {stats && (
      <section className="relative px-6 py-8" style={{ borderTop: `1px solid ${EDGE}`, borderBottom: `1px solid ${EDGE}` }}>
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-center gap-x-12 gap-y-4 text-center">
          {provaKeys.map((key, i) => {
            const s = resolveStat(stats, key);
            if (!s) return null;
            return (
              <Reveal key={key} delay={i * 90}>
                <div className="flex items-baseline gap-2.5">
                  <span className="text-[15px] font-semibold" style={{ color: INK, fontFamily: MONO }}><CountUp to={s.v} fmt={s.fmt} /></span>
                  <span className="text-[12px]" style={{ color: MUTED }}>{s.l}</span>
                </div>
              </Reveal>
            );
          })}
        </div>
      </section>
      )}

      {/* 3 · Wall de portais — prova de cobertura */}
      <section className="relative px-6 py-14">
        <div className="max-w-5xl mx-auto text-center">
          <p className="text-[15px] font-medium mb-8" style={{ color: INK }}>
            Integrado aos principais portais de compras públicas do Brasil
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-5">
            {portais.map(({ name, logo }) => (
              <div key={name} className="flex items-center gap-2.5 opacity-80 hover:opacity-100 transition-opacity">
                <img src={logo} alt={name} className="h-6 w-6 object-contain rounded-sm" referrerPolicy="no-referrer" />
                <span className="text-[12px] font-medium whitespace-nowrap" style={{ color: MUTED }}>{name}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4 · O fluxo — PNCP chegando agora */}
      <div id="demo">
        <PncpDemoSection />
      </div>

      {/* 4a · O problema — nomeia a dor antes de vender (padrão LicitaFlow) */}
      <section className="relative py-20 px-6" style={{ borderTop: `1px solid ${EDGE}` }}>
        <div className="max-w-6xl mx-auto">
          <p className="text-[11px] mb-3" style={{ color: SIGNAL, fontFamily: MONO }}>o problema</p>
          <h2 className="text-3xl sm:text-4xl font-medium mb-4 max-w-2xl" style={{ color: INK, fontFamily: DISPLAY, letterSpacing: "-0.02em" }}>
            O pregão não é onde se perde dinheiro. É no que vem depois dele.
          </h2>
          <p className="text-[15px] leading-relaxed mb-12 max-w-2xl" style={{ color: MUTED }}>
            Achar edital é a parte fácil. O prejuízo mora no dia a dia —
            prazo perdido, ata vencida, empenho esquecido.
          </p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-px rounded-md overflow-hidden" style={{ background: EDGE, border: `1px solid ${EDGE}` }}>
            {dores.map((d, i) => (
              <Reveal key={d.title} delay={i * 60}>
                <Tilt max={3}>
                  <div className="px-5 py-6 h-full" style={{ background: ABYSS }}>
                    <AlertTriangle className="w-4 h-4 mb-3" style={{ color: ACTION }} />
                    <h3 className="text-[14px] font-medium mb-1.5" style={{ color: INK }}>{d.title}</h3>
                    <p className="text-[12.5px] leading-relaxed" style={{ color: MUTED }}>{d.desc}</p>
                  </div>
                </Tilt>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* 4b · Funcionalidades — grade assimétrica */}
      <section id="funcionalidades" className="relative py-20 px-6" style={{ borderTop: `1px solid ${EDGE}` }}>
        <div className="max-w-6xl mx-auto">
          <div className="max-w-2xl mb-14">
            <p className="text-[11px] mb-3" style={{ color: SIGNAL, fontFamily: MONO }}>a solução</p>
            <h2 className="text-3xl sm:text-4xl font-medium mb-4" style={{ color: INK, fontFamily: DISPLAY, letterSpacing: "-0.02em" }}>Veja tudo o que você terá ao acessar.</h2>
            <p className="text-[15px] leading-relaxed" style={{ color: MUTED }}>
              O alerta diz que o edital existe. O parecer diz se vale entrar,
              onde está a multa e até quando dá para decidir.
            </p>
          </div>
          <div className="grid lg:grid-cols-[1.1fr_1fr] gap-10 lg:gap-14 items-start">
            <ParecerReal />
            <div>
              {features.map(({ tag, icon: Icon, title, desc, stat, ...rest }) => {
                const line = "statKey" in rest ? dynStat(rest.statKey as StatKey) : stat;
                return (
                <div key={title} className="flex gap-4 py-5 first:pt-0" style={{ borderTop: `1px solid ${EDGE}` }}>
                  <Icon className="w-5 h-5 flex-shrink-0 mt-0.5" style={{ color: SIGNAL }} />
                  <div>
                    <p className="text-[11px] mb-1" style={{ color: SIGNAL, fontFamily: MONO }}>{tag.toLowerCase()}</p>
                    <h3 className="font-semibold mb-1 text-[15px]" style={{ color: INK }}>{title}</h3>
                    <p className="text-[13px] leading-relaxed" style={{ color: MUTED }}>{desc}</p>
                    {line && <p className="text-[11px] mt-2 tabular-nums" style={{ color: SIGNAL, fontFamily: MONO }}>{line}</p>}
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 4c · Sicx — o canal novo que os concorrentes não cobrem */}
      <section className="relative py-16 px-6" style={{ borderTop: `1px solid ${EDGE}` }}>
        <div className="max-w-6xl mx-auto">
          <Reveal>
            <div className="rounded-md px-6 py-7 sm:px-8 flex flex-col sm:flex-row sm:items-center gap-6" style={{ background: "rgba(240,122,10,0.06)", border: "1px solid rgba(240,122,10,0.3)" }}>
              <span className="w-11 h-11 rounded-md flex items-center justify-center shrink-0" style={{ background: "rgba(240,122,10,0.14)" }}>
                <Zap className="w-5 h-5" style={{ color: ACTION }} />
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-[11px] mb-1.5" style={{ color: ACTION, fontFamily: MONO }}>novo canal · decreto 13.106/2026</p>
                <h2 className="text-xl sm:text-2xl font-medium mb-2" style={{ color: INK, fontFamily: DISPLAY, letterSpacing: "-0.01em" }}>
                  O governo abriu um canal sem edital. A gente já monitora.
                </h2>
                <p className="text-[14px] leading-relaxed" style={{ color: MUTED }}>
                  O Sicx (Contrata+Brasil) é o marketplace federal de compras expressas: o órgão publica
                  a demanda e o credenciado oferta — sem pregão, sem disputa. O LiciteAgora acompanha as
                  oportunidades e avisa quando surge uma na sua atividade.
                </p>
              </div>
              <div className="shrink-0 sm:text-right">
                <p className="text-[11px] mb-3" style={{ color: MUTED, fontFamily: MONO }}>sem edital · sem disputa · credenciamento gov.br gratuito</p>
                <Link
                  href="/signup"
                  onClick={() => trackCta("sicx")}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md font-bold text-[13px] text-white transition-opacity hover:opacity-90"
                  style={{ background: ACTION }}
                >
                  Ver oportunidades do Sicx <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* 5 · Como funciona — timeline de 3 momentos */}
      <section id="como-funciona" className="relative py-20 px-6">
        <div className="max-w-6xl mx-auto">
          <p className="text-[11px] mb-3" style={{ color: SIGNAL, fontFamily: MONO }}>o fluxo</p>
          <h2 className="text-3xl sm:text-4xl font-medium mb-14" style={{ color: INK, fontFamily: DISPLAY, letterSpacing: "-0.02em" }}>O edital publica. A máquina lê. Você decide.</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-10 gap-y-10">
            {steps.map(({ n, title, desc, stat, ...rest }, i) => {
              const line = "statKey" in rest ? dynStat(rest.statKey as StatKey) : stat;
              return (
              <Reveal key={n} delay={i * 110}>
                <Tilt>
                  <div className="rounded-md overflow-hidden h-full" style={{ border: `1px solid ${EDGE}` }}>
                    <div className="relative h-36 px-4 flex items-center" style={{ background: ABYSS }}>
                      <StepArtifact n={n} />
                      <p className="absolute top-3 right-4 text-[13px] tabular-nums" style={{ color: SIGNAL, fontFamily: MONO }}>{n}</p>
                    </div>
                    <div className="px-5 py-5" style={{ background: PANEL2, borderTop: `1px solid ${EDGE}` }}>
                      <h3 className="text-xl font-medium mb-2" style={{ color: INK, fontFamily: DISPLAY }}>{title}</h3>
                      <p className="text-[14px] leading-relaxed mb-4" style={{ color: MUTED }}>{desc}</p>
                      {line && <p className="text-[12px] tabular-nums" style={{ color: SIGNAL, fontFamily: MONO }}>{line}</p>}
                    </div>
                  </div>
                </Tilt>
              </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5b · Sua carteira — o pós-pregão como painel de controle */}
      <section className="relative py-20 px-6" style={{ borderTop: `1px solid ${EDGE}` }}>
        <div className="max-w-6xl mx-auto grid lg:grid-cols-[1fr_1.15fr] gap-12 items-center">
          <div>
            <p className="text-[11px] mb-3" style={{ color: SIGNAL, fontFamily: MONO }}>sua carteira</p>
            <h2 className="text-3xl sm:text-4xl font-medium mb-4" style={{ color: INK, fontFamily: DISPLAY, letterSpacing: "-0.02em" }}>Depois de ganhar, a operação continua na mesma tela.</h2>
            <p className="text-[15px] leading-relaxed mb-6" style={{ color: MUTED }}>
              Contrato, empenho, ata e certidão no mesmo lugar que encontrou o edital —
              do pregão ao pagamento, sem planilha paralela.
            </p>
            <p className="text-[12px] tabular-nums" style={{ color: SIGNAL, fontFamily: MONO }}>o ciclo fecha onde a concorrência termina</p>
          </div>
          <Reveal>
            <CarteiraPanel />
          </Reveal>
        </div>
      </section>

      {/* Para quem é — o visitante se reconhece antes de comparar */}
      <section className="relative py-20 px-6" style={{ borderTop: `1px solid ${EDGE}` }}>
        <div className="max-w-6xl mx-auto">
          <p className="text-[11px] mb-3" style={{ color: SIGNAL, fontFamily: MONO }}>para quem é</p>
          <h2 className="text-3xl sm:text-4xl font-medium mb-3" style={{ color: INK, fontFamily: DISPLAY, letterSpacing: "-0.02em" }}>Feito para quem vive licitação na prática.</h2>
          <p className="text-[15px] mb-10" style={{ color: MUTED }}>Se a sua empresa vende ou quer vender ao governo, um destes é você.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px rounded-md overflow-hidden" style={{ background: EDGE, border: `1px solid ${EDGE}` }}>
            {segmentos.map((s, i) => {
              const line = dynStat(s.statKey);
              return (
              <Reveal key={s.title} delay={i * 80}>
                <Tilt max={3}>
                  <div className="px-5 py-6 h-full" style={{ background: ABYSS }}>
                    <h3 className="text-[15px] font-semibold mb-2" style={{ color: INK }}>{s.title}</h3>
                    <p className="text-[13px] leading-relaxed mb-3" style={{ color: MUTED }}>{s.desc}</p>
                    {line && <p className="text-[11px] tabular-nums" style={{ color: SIGNAL, fontFamily: MONO }}>{line}</p>}
                  </div>
                </Tilt>
              </Reveal>
              );
            })}
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            {["controla pregão em planilha", "tem mais de um CNPJ", "já perdeu um prazo", "equipe dividindo edital no WhatsApp"].map((c) => (
              <span key={c} className="text-[11px] px-3 py-1.5 rounded-full" style={{ border: `1px solid ${EDGE}`, color: MUTED, fontFamily: MONO }}>{c}</span>
            ))}
          </div>
        </div>
      </section>

      {/* Cobertura real — números agregados do índice (sem pessoas, sem stock) */}
      {stats && (
      <section className="relative py-20 px-6" style={{ borderTop: `1px solid ${EDGE}` }}>
        <div className="max-w-6xl mx-auto">
          <p className="text-[11px] mb-3" style={{ color: SIGNAL, fontFamily: MONO }}>cobertura real</p>
          <h2 className="text-3xl sm:text-4xl font-medium mb-4 max-w-2xl" style={{ color: INK, fontFamily: DISPLAY, letterSpacing: "-0.02em" }}>
            Não é promessa. É o que já está indexado.
          </h2>
          <p className="text-[15px] leading-relaxed mb-10 max-w-2xl" style={{ color: MUTED }}>
            Cada número abaixo vem do histórico público do PNCP que a máquina já processou —
            contratos, atas e empenhos ligados a fornecedores de verdade.
          </p>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-px rounded-md overflow-hidden" style={{ background: EDGE, border: `1px solid ${EDGE}` }}>
            {(["contratos", "atas", "empenhos", "orgaos", "fornecedores", "ufsMun"] as StatKey[]).map((key, i) => {
              const s = resolveStat(stats, key);
              if (!s) return null;
              return (
                <Reveal key={key} delay={i * 70}>
                  <div className="px-6 py-7 h-full" style={{ background: ABYSS }}>
                    <p className="text-2xl sm:text-3xl font-semibold tabular-nums mb-1.5" style={{ color: INK, fontFamily: MONO }}>
                      <CountUp to={s.v} fmt={s.fmt} />
                    </p>
                    <p className="text-[12px]" style={{ color: MUTED }}>{s.l}</p>
                  </div>
                </Reveal>
              );
            })}
          </div>
          <p className="text-[11px] mt-4" style={{ color: MUTED, fontFamily: MONO }}>fonte: PNCP · atualizado continuamente pelo monitor</p>
        </div>
      </section>
      )}

      {/* Monitor de chat — web, desktop e mobile */}
      <section className="relative py-20 px-6" style={{ borderTop: `1px solid ${EDGE}` }}>
        <div className="max-w-6xl mx-auto grid lg:grid-cols-[1fr_1.15fr] gap-12 items-center">
          <div>
            <p className="text-[11px] mb-3" style={{ color: SIGNAL, fontFamily: MONO }}>monitor de chat</p>
            <h2 className="text-3xl sm:text-4xl font-medium mb-4" style={{ color: INK, fontFamily: DISPLAY, letterSpacing: "-0.02em" }}>O pregoeiro convocou. Você já sabe.</h2>
            <p className="text-[15px] leading-relaxed mb-6" style={{ color: MUTED }}>
              O chat do pregão fica vigiado durante toda a sessão. Melhor lance, convocação de
              documentação, item encerrado — o alerta chega onde você estiver, na hora.
            </p>
            <div className="flex flex-wrap gap-2 mb-6">
              {["web", "desktop", "mobile"].map((d) => (
                <span key={d} className="text-[11px] px-3 py-1.5 rounded-full" style={{ border: `1px solid ${EDGE}`, color: INK, fontFamily: MONO }}>{d}</span>
              ))}
            </div>
            <p className="text-[12px] tabular-nums" style={{ color: SIGNAL, fontFamily: MONO }}>o alerta chega com o prazo — não depois dele</p>
          </div>

          <Reveal>
          <div className="relative">
            {/* frame de browser — o monitor na web/desktop */}
            <div className="rounded-md overflow-hidden" style={{ border: `1px solid ${EDGE}`, background: PANEL2 }}>
              <div className="flex items-center gap-2 px-3.5 py-2.5" style={{ borderBottom: `1px solid ${EDGE}`, background: GLASS }}>
                <span className="flex gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: "rgba(255,255,255,0.18)" }} />
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: "rgba(255,255,255,0.18)" }} />
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: "rgba(255,255,255,0.18)" }} />
                </span>
                <span className="flex-1 text-center text-[10px] truncate px-6" style={{ color: MUTED, fontFamily: MONO }}>pregão 042/2026 · chat da sessão</span>
                <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: SIGNAL }} />
              </div>
              <ChatLog />
            </div>

            {/* push no celular */}
            <div className="absolute -bottom-7 right-3 sm:-right-4 w-60 rounded-lg p-3 shadow-2xl" style={{ background: "#0a2138", border: `1px solid ${EDGE}` }}>
              <div className="flex items-center gap-2 mb-1.5">
                <Bell className="w-3.5 h-3.5" style={{ color: ACTION }} />
                <span className="text-[10px]" style={{ color: MUTED, fontFamily: MONO }}>agora · LiciteAgora</span>
              </div>
              <p className="text-[12px] font-semibold leading-snug" style={{ color: INK }}>Convocação do pregoeiro — documentação em 10 min</p>
            </div>
          </div>
          </Reveal>
        </div>
      </section>

      {/* 6 · Comparação — frio, factual */}
      <section className="relative py-20 px-6" style={{ borderTop: `1px solid ${EDGE}` }}>
        <div className="max-w-4xl mx-auto">
          <p className="text-[11px] mb-3" style={{ color: SIGNAL, fontFamily: MONO }}>a diferença</p>
          <h2 className="text-3xl sm:text-4xl font-medium mb-3" style={{ color: INK, fontFamily: DISPLAY, letterSpacing: "-0.02em" }}>Alerta de edital ≠ edital lido</h2>
          <p className="text-[15px] mb-10" style={{ color: MUTED }}>O que muda na sua segunda-feira.</p>
          <div className="rounded-md overflow-hidden" style={{ border: `1px solid ${EDGE}` }}>
            <div className="grid grid-cols-2 text-[12px] font-semibold" style={{ background: GLASS }}>
              <div className="px-5 py-3" style={{ color: MUTED, fontFamily: MONO }}>hoje, na mão</div>
              <div className="px-5 py-3" style={{ color: SIGNAL, fontFamily: MONO, borderLeft: `1px solid ${EDGE}` }}>com o LiciteAgora</div>
            </div>
            {comparacao.map((row, i) => (
              <div key={row.hoje} className="grid grid-cols-2" style={{
                borderTop: `1px solid ${EDGE}`,
                background: i === comparacao.length - 1 ? "rgba(56,217,169,0.05)" : "transparent",
              }}>
                <div className="px-5 py-4 text-[14px] leading-snug" style={{ color: MUTED }}>{row.hoje}</div>
                <div className="px-5 py-4 text-[14px] leading-snug font-medium" style={{ color: INK, borderLeft: `1px solid ${EDGE}` }}>{row.maquina}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6b · Troca — fala com quem já paga outra ferramenta */}
      <section className="relative py-20 px-6" style={{ borderTop: `1px solid ${EDGE}` }}>
        <div className="max-w-6xl mx-auto grid lg:grid-cols-2 gap-12 items-center">
          <div>
            <p className="text-[11px] mb-3" style={{ color: SIGNAL, fontFamily: MONO }}>troca</p>
            <h2 className="text-3xl sm:text-4xl font-medium mb-4" style={{ color: INK, fontFamily: DISPLAY, letterSpacing: "-0.02em" }}>Já paga alerta de edital? Compare em trinta segundos.</h2>
            <ul className="space-y-4 text-[14px] leading-relaxed" style={{ color: MUTED }}>
              <li className="flex gap-3"><CheckCircle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: SIGNAL }} /><span>O que chega hoje: <em style={{ color: INK }}>"saiu edital no seu segmento"</em>. O que chega aqui: objeto, prazo, valor e a cláusula de multa — já lidos.</span></li>
              <li className="flex gap-3"><CheckCircle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: SIGNAL }} /><span>Sem fidelidade. Sete dias grátis, cancela em um clique — o risco da troca é zero.</span></li>
              <li className="flex gap-3"><CheckCircle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: SIGNAL }} /><span>Todos os seus CNPJs na mesma conta, com alertas e editais separados por empresa.</span></li>
            </ul>
            <p className="mt-6 text-[13px]" style={{ color: MUTED }}>
              Travado em contrato com outra ferramenta?{" "}
              <a href="mailto:comercial@liciteagora.com.br" className="font-semibold hover:text-white transition-colors" style={{ color: INK }}>Fale com a gente</a>.
            </p>
          </div>
          <div className="rounded-md p-6 sm:p-8" style={{ background: GLASS, border: `1px solid ${EDGE}`, backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)" }}>
            <p className="text-[12px] mb-4" style={{ color: SIGNAL, fontFamily: MONO }}>o que sua ferramenta não mostra, seu CNPJ mostra agora</p>
            <CnpjLookup position="troca" />
          </div>
        </div>
      </section>

      {/* 7 · Objeções */}
      <section className="relative py-20 px-6" style={{ borderTop: `1px solid ${EDGE}` }}>
        <div className="max-w-3xl mx-auto">
          <p className="text-[11px] mb-3" style={{ color: SIGNAL, fontFamily: MONO }}>perguntas frequentes</p>
          <h2 className="text-3xl sm:text-4xl font-medium mb-10" style={{ color: INK, fontFamily: DISPLAY, letterSpacing: "-0.02em" }}>Perguntas que todo fornecedor faz</h2>
          <div>
            {objecoes.map((o) => (
              <div key={o.q} className="py-5" style={{ borderTop: `1px solid ${EDGE}` }}>
                <p className="text-[16px] font-semibold mb-1.5" style={{ color: INK }}>{o.q}</p>
                <p className="text-[14px] leading-relaxed" style={{ color: MUTED }}>{o.a}</p>
              </div>
            ))}
            <div style={{ borderTop: `1px solid ${EDGE}` }} />
          </div>
        </div>
      </section>

      {/* 8 · Preço — ancorado no custo da dor */}
      <section id="preco" ref={precoRef} className="relative py-20 px-6" style={{ borderTop: `1px solid ${EDGE}` }}>
        <div className="max-w-6xl mx-auto">
          <div className="max-w-2xl mb-14">
            <p className="text-[11px] mb-3" style={{ color: SIGNAL, fontFamily: MONO }}>investimento</p>
            <h2 className="text-3xl sm:text-4xl font-medium" style={{ color: INK, fontFamily: DISPLAY, letterSpacing: "-0.02em" }}>O preço é esse. O que entra está embaixo. Cancela quando quiser.</h2>
            <p className="mt-4 text-[16px] leading-relaxed" style={{ color: MUTED }}>
              Num pregão de R$ 80 mil, dar o lance 10% abaixo da margem custa R$ 8.000 —{" "}
              <span style={{ color: INK }}>40 meses de assinatura Profissional</span>.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {plans.map((p, i) => (
              <Reveal key={p.name} delay={i * 100}>
              <Tilt max={4}>
              <div className="relative flex flex-col p-7 rounded-md h-full"
                style={{
                  background: p.highlight ? "rgba(3,56,114,0.35)" : GLASS,
                  border: p.highlight ? `1px solid ${ACTION}` : `1px solid ${EDGE}`,
                  backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)",
                }}
              >
                {p.badge && (
                  <div className="absolute -top-3 left-7">
                    <span className="px-3 py-1 rounded text-[11px] font-bold" style={{ background: ACTION, color: "#fff" }}>{p.badge}</span>
                  </div>
                )}
                {bfActive && p.name === "Empresarial" && (
                  <div className="absolute -top-3 left-7">
                    <span className="px-3 py-1 rounded text-[11px] font-bold" style={{ background: "#ffd54f", color: "#0a0a0a" }}>BLACK FRIDAY · até 30/11</span>
                  </div>
                )}
                <div className="mb-6 mt-2">
                  <p className="text-[13px] font-semibold mb-1" style={{ color: MUTED, fontFamily: MONO }}>{p.name.toLowerCase()}</p>
                  <p className="text-[12px] mb-4 min-h-[2.5rem]" style={{ color: MUTED }}>{p.desc}</p>
                  <p className="flex items-baseline gap-1.5" style={{ color: INK }}>
                    {bfActive && p.name === "Empresarial" ? (
                      <>
                        <span className="text-lg line-through" style={{ color: MUTED }}>R$ 397</span>
                        <span className="text-4xl font-medium tabular-nums" style={{ fontFamily: DISPLAY, color: "#ffd54f" }}>R$ 97</span>
                        <span className="text-[14px]" style={{ color: MUTED }}>/mês</span>
                      </>
                    ) : p.priceMonthly ? (
                      <>
                        <span className="text-4xl font-medium tabular-nums" style={{ fontFamily: DISPLAY }}>R$ {p.priceMonthly}</span>
                        <span className="text-[14px]" style={{ color: MUTED }}>{p.period}</span>
                      </>
                    ) : (
                      <span className="text-4xl font-medium" style={{ fontFamily: DISPLAY }}>sob consulta</span>
                    )}
                  </p>
                  {p.sub && (
                    <p className="text-[12px] mt-1.5" style={{ color: MUTED }}>
                      {bfActive && p.name === "Empresarial" ? "ou R$ 780 por ano · análises IA limitadas a 10/mês" : p.sub}
                    </p>
                  )}
                </div>
                <ul className="space-y-2.5 mb-8 flex-1">
                  {p.features.map((f: string) => (
                    <li key={f} className="flex items-start gap-2.5 text-[13px]" style={{ color: MUTED }}>
                      <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: p.highlight ? "#ffd54f" : SIGNAL }} />
                      {f}
                    </li>
                  ))}
                </ul>
                <Link
                  href={bfActive && p.name === "Empresarial" ? "/checkout/empresarial?period=monthly" : p.href}
                  onClick={() => {
                    if (p.href === "/signup") trackCta("pricing", p.cta);
                    if (bfActive && p.name === "Empresarial") trackLanding("landing:bf_card_click");
                  }}
                >
                  <button className="w-full py-3 rounded-md font-bold text-[14px] transition-opacity hover:opacity-90"
                    style={p.highlight || (bfActive && p.name === "Empresarial")
                      ? { background: p.highlight ? ACTION : "#ffd54f", color: p.highlight ? "#fff" : "#0a0a0a" }
                      : { border: `1px solid ${EDGE}`, color: INK, background: "transparent" }
                    }
                  >
                    {bfActive && p.name === "Empresarial" ? "Garantir por R$ 97" : p.cta}
                  </button>
                </Link>
                {p.href === "/signup" && (
                  <a href="mailto:comercial@liciteagora.com.br"
                    className="mt-3 block text-center text-[12px] font-medium transition-colors hover:text-white"
                    style={{ color: MUTED }}>
                    Falar com um consultor
                  </a>
                )}
              </div>
              </Tilt>
              </Reveal>
            ))}
          </div>
          <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-x-8 gap-y-2 text-[13px]" style={{ color: MUTED }}>
            <span>Implantação assistida</span>
            <span className="hidden sm:block w-px h-4" style={{ background: EDGE }} />
            <span>Suporte técnico dedicado</span>
            <span className="hidden sm:block w-px h-4" style={{ background: EDGE }} />
            <span>Upgrade ou downgrade quando quiser</span>
          </div>
        </div>
      </section>

      {/* 9 · CTA final — o mecanismo de novo, não só um botão */}
      <section className="relative py-24 px-6 overflow-hidden" style={{ borderTop: `1px solid ${EDGE}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/bg-handshake.jpg" alt="" aria-hidden className="absolute inset-0 w-full h-full object-cover" style={{ filter: "saturate(0.7) brightness(0.55)" }} />
        <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(2,13,28,0.88) 0%, rgba(2,13,28,0.94) 100%)" }} />
        <div className="relative max-w-3xl mx-auto">
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-medium mb-5 leading-[1.1]" style={{ color: INK, fontFamily: DISPLAY, letterSpacing: "-0.02em" }}>
            Em dúvida se serve para a sua empresa? O CNPJ responde em trinta segundos.
          </h2>
          <p className="text-[17px] mb-10 max-w-xl" style={{ color: MUTED }}>Seus contratos no PNCP e os editais abertos do seu segmento, na tela — sem cadastro.</p>
          <CnpjLookup position="final" />
          <p className="mt-8 text-[13px]" style={{ color: MUTED }}>
            Já tem uma conta?{" "}<Link href="/login" className="hover:text-white transition-colors font-semibold" style={{ color: INK }}>Entrar</Link>
          </p>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="relative py-14 px-6" style={{ borderTop: `1px solid ${EDGE}`, background: HULL }}>
        <div className="max-w-5xl mx-auto">
          <div className="flex flex-col md:flex-row items-start justify-between gap-10">
            <div>
              <img src="/logo_oficial.png" alt="LiciteAgora" className="h-14 md:h-16 w-auto object-contain mb-3" />
              <p className="text-[14px] max-w-xs" style={{ color: MUTED }}>Leitura de editais, prazos e contratos públicos para quem vende ao governo.</p>
            </div>
            <div className="flex flex-wrap gap-12 text-[14px]">
              <div className="flex flex-col gap-2.5">
                <p className="font-semibold text-[13px]" style={{ color: INK }}>Produto</p>
                <a href="#funcionalidades" className="hover:text-white transition-colors" style={{ color: MUTED }}>Funcionalidades</a>
                <a href="#preco"           className="hover:text-white transition-colors" style={{ color: MUTED }}>Preços</a>
                <a href="#demo"            className="hover:text-white transition-colors" style={{ color: MUTED }}>Edital lido ao vivo</a>
                <Link href="/apresentacao" className="hover:text-white transition-colors" style={{ color: MUTED }}>Demonstração</Link>
              </div>
              <div className="flex flex-col gap-2.5">
                <p className="font-semibold text-[13px]" style={{ color: INK }}>Empresa</p>
                <a href="mailto:comercial@liciteagora.com.br" className="hover:text-white transition-colors" style={{ color: MUTED }}>Contato</a>
                <Link href="/login" className="hover:text-white transition-colors" style={{ color: MUTED }}>Entrar</Link>
              </div>
            </div>
          </div>
          <div className="mt-12 pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-[12px]" style={{ borderTop: `1px solid ${EDGE}`, color: MUTED }}>
            <p>© {year} LiciteAgora.com.br · Todos os direitos reservados. Proibida a reprodução sem autorização.</p>
            <p>comercial@liciteagora.com.br</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

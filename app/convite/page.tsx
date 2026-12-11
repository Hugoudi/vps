"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Input } from "@/components/ui/input";
import { ArrowRight, CheckCircle, Lock, ScanLine } from "lucide-react";
import { Space_Grotesk, JetBrains_Mono } from "next/font/google";
import type { FunnelData } from "@/lib/funnel-tracking";
import { useWaLink, waMessage } from "@/lib/whatsapp";

const display = Space_Grotesk({ subsets: ["latin"] });
const mono = JetBrains_Mono({ subsets: ["latin"] });
const DISPLAY = display.style.fontFamily;
const MONO = mono.style.fontFamily;

// Navy #033872 é o fundo oficial da logo — a página usa a mesma cor
// para o logotipo se fundir sem retângulo visível.
const BG     = "#033872";
const PANEL  = "#02264b";
const PANEL2 = "#011d3a";
const LINE   = "rgba(255,255,255,0.08)";
const INK    = "#e8ecf4";
const MUTED  = "#8a93a8";
const ACTION = "#f07a0a";
const VERD   = "#38d9a9";

// Contexto de atribuição vai na RAIZ do body — a API lê body.email/source/
// campaignId no topo; dentro de `data` eles eram descartados (source=null no banco).
interface TrackCtx {
  email?: string;
  source?: string;
  campaignId?: string;
  signupToken?: string;
}

// convite:viewed = a página renderizou (pode ser scanner de email)
function trackConviteViewed(data: FunnelData, ctx: TrackCtx) {
  if (typeof window !== "undefined") {
    fetch("/api/funnel/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "convite:viewed", stage: "acquisition",
        email: ctx.email, source: ctx.source, campaignId: ctx.campaignId,
        signupToken: ctx.signupToken, data,
      }),
    }).catch(() => {});
  }
}
// signup:start = usuário interagiu de verdade (pointer/teclado/foco).
// Scanner executa JS mas nunca gera gesto — fica só no convite:viewed.
function trackSignupStart(data: FunnelData, ctx: TrackCtx) {
  if (typeof window !== "undefined") {
    import("@/lib/funnel-tracking").then(m => m.trackSignupStart(data));
    fetch("/api/funnel/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "signup:start", stage: "acquisition",
        email: ctx.email, source: ctx.source, campaignId: ctx.campaignId,
        signupToken: ctx.signupToken, data,
      }),
    }).catch(() => {});
  }
}
function trackSignupComplete(data: FunnelData & { hasBidAuto: boolean }) {
  if (typeof window !== "undefined") {
    import("@/lib/funnel-tracking").then(m => m.trackSignupComplete(data));
  }
}
function trackSignupError(data: FunnelData, ctx: TrackCtx) {
  if (typeof window !== "undefined") {
    fetch("/api/funnel/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "signup:error", stage: "acquisition",
        email: ctx.email, source: ctx.source, campaignId: ctx.campaignId,
        signupToken: ctx.signupToken, data,
      }),
    }).catch(() => {});
  }
}
function trackSignupAbandoned(ctx: TrackCtx) {
  if (typeof window !== "undefined") {
    // sendBeacon sobrevive ao unload da página; fetch em beforeunload é descartado
    const payload = JSON.stringify({
      event: "signup:abandoned", stage: "churn",
      email: ctx.email, source: ctx.source, campaignId: ctx.campaignId,
      signupToken: ctx.signupToken,
      data: { source: ctx.source },
    });
    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/funnel/track", new Blob([payload], { type: "application/json" }));
    } else {
      fetch("/api/funnel/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    }
  }
}

function fmtDate(s: string | null) {
  if (!s) return "";
  try { return new Date(s).toLocaleDateString("pt-BR", { timeZone: "UTC" }); } catch { return s; }
}

function fmtCurrency(v: string | number | null) {
  if (v == null) return "";
  const n = typeof v === "string" ? parseFloat(v) : v;
  if (isNaN(n)) return "";
  return n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Copy adaptada por tipo de documento — consistente com o email:
// Ata = habilitação (não venda), Empenho = reserva orçamentária.
function docLabel(tipo: string | null): string {
  const t = (tipo ?? "").toLowerCase();
  if (t.includes("ata de registro") || t.includes("adesão") || t.includes("adesao")) return "Ata de Registro de Preços";
  if (t.includes("empenho")) return "Empenho";
  return "Contrato";
}
function valorLabel(tipo: string | null): string {
  const t = (tipo ?? "").toLowerCase();
  if (t.includes("ata de registro") || t.includes("adesão") || t.includes("adesao")) return "Valor total da ata";
  if (t.includes("empenho")) return "Valor empenhado";
  return "Valor do contrato";
}
function numeroLabel(tipo: string | null): string {
  const t = (tipo ?? "").toLowerCase();
  if (t.includes("ata de registro") || t.includes("adesão") || t.includes("adesao")) return "Número da ata";
  if (t.includes("empenho")) return "Número do empenho";
  return "Número do contrato";
}

// Preview do que já está mapeado para o CNPJ — vem do GET signup-token,
// computado só do nosso banco (sem chamada ao PNCP).
interface PreviewRegistro {
  tipo: string | null;
  orgao: string | null;
  valor: number | null;
  dataPublicacao: string | null;
  numero: string | null;
}
interface PreviewPcaItem {
  orgao: string;
  uf: string | null;
  descricao: string;
  valor: number;
  dataDesejada: string | null;
}
interface ConvitePreview {
  registros: { total: number; valorTotal: number; orgaos: number; items: PreviewRegistro[] };
  pca: { total: number; items: PreviewPcaItem[] };
  concorrentes?: { total: number; valorTotal: number; items: { nome: string; tipo: string | null; valor: number | null }[] } | null;
}

function Field({ label, children, mono: useMono = false }: { label: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="py-3" style={{ borderTop: `1px solid ${LINE}` }}>
      <p className="text-[11px] mb-1" style={{ color: MUTED, fontFamily: MONO, letterSpacing: "0.04em" }}>{label}</p>
      <div className="text-[15px] font-medium" style={{ color: INK, fontFamily: useMono ? MONO : undefined }}>{children}</div>
    </div>
  );
}


function ConviteContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [tokenParam, setTokenParam] = useState<string | null>(null);
  // Refs (não state): o beforeunload pode disparar antes do React re-renderizar,
  // o que enviaria um signup:abandoned falso em todo cadastro concluído.
  const completedRef = useRef(false);
  const abandonedRef = useRef(false);
  // Só conta "abandoned" quem de fato iniciou (interagiu). Scanner que renderiza
  // e sai não gera churn falso.
  const startedRef = useRef(false);
  const startDataRef = useRef<FunnelData>({});
  // Armado quando o token carrega — habilita o listener de primeiro gesto.
  const [engagementArmed, setEngagementArmed] = useState(false);
  // beforeunload registrado uma única vez captura state inicial (vazio) —
  // o ctx de atribuição fica em ref para o abandoned sair com email/token.
  const trackCtxRef = useRef<TrackCtx>({});
  const [tokenLoading, setTokenLoading] = useState(false);
  const [tokenError, setTokenError] = useState<string | null>(null);

  const [orgaoParam, setOrgaoParam] = useState<string | null>(null);
  const [ufParam, setUfParam] = useState<string | null>(null);
  const [pncpParam, setPncpParam] = useState<string | null>(null);
  const [valorParam, setValorParam] = useState<string | null>(null);
  const [vigenciaFimParam, setVigenciaFimParam] = useState<string | null>(null);
  const [cnpjFornParam, setCnpjFornParam] = useState<string | null>(null);
  const [objetoParam, setObjetoParam] = useState<string | null>(null);
  const [compraKeyParam, setCompraKeyParam] = useState<string | null>(null);
  const [nomeFornParam, setNomeFornParam] = useState<string | null>(null);
  const [emailFornParam, setEmailFornParam] = useState<string | null>(null);
  const [telFornParam, setTelFornParam] = useState<string | null>(null);
  const [cnaeFornParam, setCnaeFornParam] = useState<string | null>(null);
  const [campaignIdParam, setCampaignIdParam] = useState<string | null>(null);
  const [numeroContratoParam, setNumeroContratoParam] = useState<string | null>(null);
  const [dataPubParam, setDataPubParam] = useState<string | null>(null);
  const [tipoContratoParam, setTipoContratoParam] = useState<string | null>(null);
  const [vigenciaInicioParam, setVigenciaInicioParam] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState("");
  const [emailEditable, setEmailEditable] = useState(false);
  const [emailJaCadastrado, setEmailJaCadastrado] = useState(false);
  const [preview, setPreview] = useState<ConvitePreview | null>(null);
  const [gated, setGated] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const formPanelRef = useRef<HTMLDivElement>(null);
  const waConvite = useWaLink(waMessage({ empresa: nomeFornParam, orgao: orgaoParam, origem: "convite" }));

  // Dossiê/vitrine clicável: leva ao formulário e mede o interesse real
  // (convite:card_clicked = viu a prova e quis o resto).
  function goToForm(card: string) {
    fetch("/api/funnel/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "convite:card_clicked", stage: "acquisition",
        signupToken: trackCtxRef.current.signupToken,
        data: { card },
      }),
    }).catch(() => {});
    formPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    formPanelRef.current?.animate(
      [{ boxShadow: "0 0 0 2px rgba(240,122,10,0.9)" }, { boxShadow: "0 0 0 0 rgba(240,122,10,0)" }],
      { duration: 1200 }
    );
  }

  useEffect(() => {
    setMounted(true);
    const handleBeforeUnload = () => {
      if (startedRef.current && !completedRef.current && !abandonedRef.current) {
        abandonedRef.current = true;
        trackSignupAbandoned({ source: "email_token", ...trackCtxRef.current });
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  // Já autenticado → não precisa criar conta de novo; vai direto ao painel
  // (me retorna 200 com {user:null} para anônimos — checar o payload, não o status)
  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d) => { if (d?.user?.id) router.replace("/welcome"); })
      .catch(() => {});
  }, [router]);

  // signup:start só dispara no primeiro gesto real (clique, tecla, foco em campo).
  // Scanner de email renderiza a página mas nunca gera esses eventos.
  useEffect(() => {
    if (!engagementArmed || startedRef.current) return;
    const onGesture = () => {
      if (startedRef.current) return;
      startedRef.current = true;
      trackSignupStart(startDataRef.current, trackCtxRef.current);
    };
    window.addEventListener("pointerdown", onGesture, { once: true });
    window.addEventListener("keydown", onGesture, { once: true });
    window.addEventListener("focusin", onGesture, { once: true });
    return () => {
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
      window.removeEventListener("focusin", onGesture);
    };
  }, [engagementArmed]);

  useEffect(() => {
    const t = searchParams.get("t");
    if (!t) {
      router.replace("/signup");
      return;
    }
    setTokenParam(t);

    async function loadTokenData() {
      setTokenLoading(true);
      setTokenError(null);
      const trackTokenError = (reason: string) => {
        fetch("/api/funnel/track", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ event: "convite:token_error", stage: "churn", signupToken: t, data: { reason } }),
        }).catch(() => {});
      };
      // AbortSignal.timeout não existe no Safari < 16.4; a 1ª abertura monta o dossiê (lento)
      const fetchToken = async () => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 20000);
        try { return await fetch(`/api/auth/signup-token?t=${t}`, { signal: ctrl.signal }); }
        finally { clearTimeout(timer); }
      };
      try {
        let res: Response;
        try { res = await fetchToken(); } catch { res = await fetchToken(); }
        // Token expirado é renovado no GET — só 404 (token inexistente) é erro de verdade
        if (res.status === 404) {
          trackTokenError("not_found");
          setTokenError("Token inválido. Os dados do contrato não puderam ser carregados.");
          return;
        }
        const json = await res.json();
        setGated(Boolean(json.gated));
        setPreview(json.preview ?? null);
        if (!json.data) {
          trackTokenError(json.gated ? "gated" : "no_data");
          setTokenError("Não foi possível carregar os dados do contrato. Tente novamente.");
          return;
        }
        const d = json.data as Record<string, any>;
        setOrgaoParam(d.orgao || null);
        setUfParam(d.uf || null);
        setPncpParam(d.pncp || null);
        setValorParam(d.valor != null ? String(d.valor) : null);
        setVigenciaFimParam(d.vigenciaFim || null);
        setCnpjFornParam(d.cnpjForn || null);
        setObjetoParam(d.objeto || null);
        setCompraKeyParam(d.compraKey || null);
        setNomeFornParam(d.nomeForn || null);
        setEmailFornParam(d.emailForn || null);
        setTelFornParam(d.telForn || null);
        setCnaeFornParam(d.cnaeForn || null);
        setCampaignIdParam(d.campaignId || null);
        setNumeroContratoParam(d.numeroContrato || null);
        setDataPubParam(d.dataPublicacao || null);
        setTipoContratoParam(d.tipoContrato || null);
        setVigenciaInicioParam(d.vigenciaInicio || null);
        setEmailInput(d.emailForn || "");
        // UTMs: prefere os gravados no token; fallback para a query string
        const utmSource = d.utm_source || searchParams.get("utm_source") || undefined;
        const utmCampaign = d.utm_campaign || searchParams.get("utm_campaign") || undefined;
        trackCtxRef.current = {
          email:       d.emailForn || undefined,
          source:      utmSource ?? "email_token",
          campaignId:  d.campaignId || undefined,
          signupToken: t ?? undefined,
        };
        startDataRef.current = { orgao: d.orgao || undefined, uf: d.uf || undefined, source: utmSource ?? "email_token", campaign: utmCampaign };
        setEngagementArmed(true);
        trackConviteViewed(startDataRef.current, trackCtxRef.current);

        // Taggeia a sessão no Clarity para cruzar replay com token/empresa
        try {
          const cl = (window as any).clarity;
          if (typeof cl === "function") {
            // Nomeia a sessão no Clarity: replay aparece como a empresa,
            // não "sessão anônima" — e sessões futuras do mesmo CNPJ unem.
            cl("identify", d.cnpjForn ?? t, undefined, undefined, d.nomeForn ?? undefined);
            cl("set", "signupToken", t);
            cl("set", "origem", "email_homologacao");
            if (d.nomeForn)   cl("set", "empresa",    d.nomeForn);
            if (d.cnpjForn)   cl("set", "cnpj",       d.cnpjForn);
            if (d.orgao)      cl("set", "orgao",      d.orgao);
            if (d.campaignId) cl("set", "campaignId", d.campaignId);
          }
        } catch {}

        // Identifica o lead no Tawk.to: o operador vê no Monitoring
        // empresa/CNPJ/órgão em vez de "visitante anônimo" — dá pra
        // chamar pra conversa com contexto total no momento da hesitação.
        // Retry porque o widget carrega async (afterInteractive).
        try {
          const attrs = {
            name:     d.nomeForn || "Lead convite",
            empresa:  d.nomeForn || undefined,
            cnpj:     d.cnpjForn || undefined,
            email:    d.emailForn || undefined,
            contexto: `${d.tipoContrato || "Registro"} · ${d.orgao || "?"} · R$ ${d.valor != null ? Number(d.valor).toLocaleString("pt-BR", { maximumFractionDigits: 0 }) : "?"}`,
          };
          let tawkTries = 0;
          const trackTawk = (status: "identified" | "not_loaded") => {
            const ctx = trackCtxRef.current;
            fetch("/api/funnel/track", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                event: `tawk:${status}`, stage: "acquisition",
                email: ctx.email, source: ctx.source, campaignId: ctx.campaignId,
                signupToken: ctx.signupToken,
                data: { tries: tawkTries },
              }),
            }).catch(() => {});
          };
          const identTawk = () => {
            tawkTries++;
            const api = (window as any).Tawk_API;
            if (api?.setAttributes) {
              try {
                api.setAttributes(attrs, () => {});
                api.addTags?.(["convite", "email_homologacao"], () => {});
                trackTawk("identified");
                return;
              } catch {}
            }
            // ~15s sem Tawk_API: adblock/Brave/firewall corporativo bloqueou
            // o embed — visitante nunca aparece no Monitoring.
            if (tawkTries < 10) setTimeout(identTawk, 1500);
            else trackTawk("not_loaded");
          };
          setTimeout(identTawk, 800);
        } catch {}

        // ── Pré-computar editais em background ──
        // Dispara a busca no PNCP antes do signup para que, quando o usuário
        // chegar no /welcome, o cache em memória já esteja populado.
        if (d.objeto || d.cnaeForn) {
          const ufParam = d.uf ? `&uf=${encodeURIComponent(d.uf)}` : "";
          // Extrai keywords simples do objeto para a pré-busca
          const objTokens = (d.objeto || "")
            .toLowerCase()
            .split(/[\s,;./\-–—()\[\]]+/)
            .filter((t: string) => t.length > 3)
            .filter((t: string) => !["aquisicao","compra","contratacao","fornecimento","prestacao","servico","material","secretaria","municipal","publica","necessidade"].includes(t))
            .slice(0, 3);
          if (objTokens.length > 0) {
            const termoParams = objTokens.map((t: string) => `termo=${encodeURIComponent(t)}`).join("&");
            fetch(`/api/welcome/scan?${termoParams}${ufParam}`).catch(() => {});
            console.log("[convite] Pré-busca de editais disparada:", objTokens.join(", "));
          }
        }
      } catch {
        trackTokenError("fetch_failed");
        setTokenError("Não foi possível carregar os dados do contrato. Tente novamente.");
      } finally {
        setTokenLoading(false);
      }
    }
    loadTokenData();
  }, [searchParams, router]);

  // Mostra o card de prova sempre que houver qualquer dado do registro —
  // homologação sem valor ainda prova que o email é real.
  const hasContractData = Boolean(orgaoParam || valorParam || objetoParam);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setEmailJaCadastrado(false);
    const emailFinal = (emailInput || emailFornParam || "").trim();
    if (!emailFinal) {
      setError("Informe seu e-mail para criar a conta.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailFinal)) {
      setError("E-mail inválido. Confira e tente novamente.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          t: tokenParam,
          name: "",
          email: emailFinal,
          whatsapp: telFornParam || "",
          acceptedTerms: true,
          cnpj: cnpjFornParam || "",
          orgao: orgaoParam,
          uf: ufParam,
          pncp: pncpParam,
          valor: valorParam ? parseFloat(valorParam) : null,
          vigenciaFim: vigenciaFimParam,
          cnpjForn: cnpjFornParam,
          objeto: objetoParam,
          compraKey: compraKeyParam,
          nomeForn: nomeFornParam,
          emailForn: emailFinal,
          telForn: telFornParam,
          cnaeForn: cnaeFornParam,
          campaignId: campaignIdParam,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) setEmailJaCadastrado(true);
        setError(data.error ?? "Erro ao criar conta.");
        trackSignupError(
          { status: res.status, reason: data.error },
          { ...trackCtxRef.current, email: emailFinal, signupToken: tokenParam ?? undefined },
        );
        return;
      }
      completedRef.current = true;
      trackSignupComplete({
        orgao: orgaoParam || undefined,
        uf: ufParam || undefined,
        valor: valorParam ? parseFloat(valorParam) : undefined,
        hasBidAuto: Boolean(compraKeyParam),
      });
      window.location.href = "/welcome";
    } catch {
      setError("Erro de conexão. Tente novamente.");
      trackSignupError(
        { status: 0, reason: "network" },
        { ...trackCtxRef.current, email: emailInput || emailFornParam || undefined, signupToken: tokenParam ?? undefined },
      );
    } finally {
      setLoading(false);
    }
  };

  const loadingScreen = (
    <div className="min-h-screen flex items-center justify-center" style={{ background: BG }}>
      <div className="text-center">
        <div className="w-8 h-8 border-2 border-t-transparent rounded-full animate-spin mx-auto mb-4" style={{ borderColor: VERD, borderTopColor: "transparent" }} />
        <p className="text-[13px]" style={{ color: MUTED, fontFamily: MONO }}>consultando registro...</p>
      </div>
    </div>
  );

  if (!mounted) return loadingScreen;

  return (
    <div className="min-h-screen" style={{ background: BG }}>
      {/* grid sutil de fundo — textura de terminal, bem discreta */}
      <div className="pointer-events-none fixed inset-0" style={{
        backgroundImage: `linear-gradient(${LINE} 1px, transparent 1px), linear-gradient(90deg, ${LINE} 1px, transparent 1px)`,
        backgroundSize: "72px 72px",
        opacity: 0.35,
        maskImage: "radial-gradient(ellipse 90% 60% at 50% 0%, black 30%, transparent 100%)",
        WebkitMaskImage: "radial-gradient(ellipse 90% 60% at 50% 0%, black 30%, transparent 100%)",
      }} />
      <div className="pointer-events-none fixed inset-0" style={{ background: `radial-gradient(ellipse 60% 40% at 50% -10%, rgba(56,217,169,0.07), transparent 70%)` }} />

      <header className="relative" style={{ borderBottom: `1px solid ${LINE}` }}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/">
            <Image src="/logo_oficial.png" alt="LiciteAgora" width={912} height={291} className="h-9 w-auto object-contain" priority />
          </Link>
          <div className="flex items-center gap-4 text-[13px]">
            <span className="hidden sm:inline" style={{ color: MUTED }}>Já tem conta?</span>
            <Link href="/login" className="font-semibold transition-colors" style={{ color: INK }}>Entrar</Link>
          </div>
        </div>
      </header>

      <main className="relative max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14 pb-28 lg:pb-14">
        {tokenError && (
          <div className="max-w-2xl mx-auto rounded-lg px-6 py-6" style={{ background: "rgba(179,38,30,0.1)", border: "1px solid rgba(179,38,30,0.35)" }}>
            <p className="font-semibold text-[17px]" style={{ color: "#ff8a80", fontFamily: DISPLAY }}>Este link expirou ou é inválido</p>
            <p className="mt-1.5 text-[14px]" style={{ color: MUTED }}>{tokenError}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 mr-3 inline-flex items-center gap-2 rounded-md px-5 py-2.5 font-bold text-[14px] text-white transition-opacity hover:opacity-90"
              style={{ background: ACTION }}
            >
              Tentar novamente
            </button>
            <Link
              href="/signup"
              className="mt-5 inline-flex items-center gap-2 rounded-md px-5 py-2.5 font-bold text-[14px] transition-opacity hover:opacity-90"
              style={{ border: `1px solid ${MUTED}`, color: MUTED }}
            >
              Criar conta manualmente <ArrowRight className="w-4 h-4" />
            </Link>
            <p className="mt-3 text-[12px]" style={{ color: MUTED }}>
              Leva menos de 1 minuto. Se preferir, peça um novo link respondendo o e-mail que você recebeu.
            </p>
          </div>
        )}

        {tokenLoading && (
          <div className="py-20 text-center">
            <div className="w-8 h-8 border-2 border-t-transparent rounded-full animate-spin mx-auto mb-4" style={{ borderColor: VERD, borderTopColor: "transparent" }} />
            <p className="text-[13px]" style={{ color: MUTED, fontFamily: MONO }}>localizando seu registro no PNCP...</p>
          </div>
        )}

        {!tokenError && !tokenLoading && (
          <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_440px] gap-10 lg:gap-14 items-start min-w-0">

            {/* Dossiê — o que o PNCP registrou sobre o fornecedor.
                min-w-0: grid item herda min-width:auto e não encolhe abaixo
                do conteúdo intrínseco (texto mono longo) — no mobile isso
                esticava o layout pra ~570px e o iOS dava zoom-out na página. */}
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-5">
                <span className="w-2 h-2 rounded-full animate-pulse" style={{ background: VERD }} />
                <span className="text-[12px] font-medium" style={{ color: VERD, fontFamily: MONO, letterSpacing: "0.06em" }}>registro localizado</span>
                <span className="text-[12px]" style={{ color: MUTED, fontFamily: MONO }}>· PNCP · Lei 14.133/2021</span>
              </div>

              <h1 className="text-3xl sm:text-[2.6rem] font-medium leading-[1.12] mb-4" style={{ color: INK, fontFamily: DISPLAY, letterSpacing: "-0.02em" }}>
                {orgaoParam ? (
                  <>{docLabel(tipoContratoParam)} com {orgaoParam}</>
                ) : (
                  <>{docLabel(tipoContratoParam)} encontrado(a)</>
                )}
              </h1>

              <p className="text-[15px] leading-relaxed mb-8 max-w-lg" style={{ color: MUTED }}>
                {nomeFornParam ? (
                  <>Assim como este dossiê chegou organizado até você, entregamos todas as informações da <span style={{ color: INK }}>{nomeFornParam}</span> da mesma forma: editais abertos, concorrentes e preços do seu segmento — em um único painel.</>
                ) : (
                  <>Assim como este dossiê chegou organizado até você, entregamos todas as informações da sua empresa da mesma forma: editais abertos, concorrentes e preços do seu segmento — em um único painel.</>
                )}
              </p>

              {gated ? (
                <div className="rounded-lg overflow-hidden" style={{ background: PANEL, border: `1px solid ${LINE}` }}>
                  <div className="px-6 py-8 text-center">
                    <p className="text-[22px] font-medium mb-2" style={{ color: INK, fontFamily: DISPLAY }}>
                      Sua janela gratuita encerrou
                    </p>
                    <p className="text-[14px] leading-relaxed max-w-md mx-auto mb-6" style={{ color: MUTED }}>
                      O dossiê completo ficou aberto por 24 horas. Para continuar vendo seus contratos, atas, empenhos e concorrentes, crie sua conta — teste grátis de 7 dias, depois <s>R$ 197</s> <strong style={{ color: "#f07a0a" }}>R$ 97/mês</strong> ou <strong style={{ color: "#f07a0a" }}>R$ 780/ano</strong> (Black Friday, preço travado, só até 30/11).
                    </p>
                    <button
                      onClick={() => goToForm("gated")}
                      className="inline-flex items-center gap-2 rounded-md px-6 py-3 font-bold text-[15px] text-white transition-opacity hover:opacity-90"
                      style={{ background: ACTION }}
                    >
                      Continuar com minha conta <ArrowRight className="w-4 h-4" />
                    </button>
                    <p className="mt-4 text-[12px]" style={{ color: MUTED, fontFamily: MONO }}>
                      leva menos de 1 minuto · cancele quando quiser
                    </p>
                  </div>
                </div>
              ) : hasContractData ? (
                <div
                  className="rounded-lg overflow-hidden cursor-pointer transition-colors group"
                  style={{ background: PANEL, border: `1px solid ${LINE}` }}
                  onClick={() => goToForm("dossie")}
                  role="button"
                  aria-label="Ver histórico completo — teste grátis de 7 dias"
                >
                  <div className="px-5 py-3 flex items-center gap-2" style={{ borderBottom: `1px solid ${LINE}`, background: PANEL2 }}>
                    <ScanLine className="w-3.5 h-3.5" style={{ color: VERD }} />
                    <span className="text-[11px] font-medium" style={{ color: MUTED, fontFamily: MONO, letterSpacing: "0.06em" }}>
                      extração automática · dados oficiais
                    </span>
                  </div>
                  <div className="px-5 pb-2">
                    {valorParam && (
                      <Field label={valorLabel(tipoContratoParam)}>
                        <span className="text-2xl font-semibold" style={{ fontFamily: DISPLAY }}>R$ {fmtCurrency(valorParam)}</span>
                      </Field>
                    )}
                    {(vigenciaInicioParam || vigenciaFimParam) && (
                      <Field label="Vigência">
                        {vigenciaInicioParam && vigenciaFimParam
                          ? `${fmtDate(vigenciaInicioParam)} a ${fmtDate(vigenciaFimParam)}`
                          : vigenciaFimParam
                            ? `até ${fmtDate(vigenciaFimParam)}`
                            : `a partir de ${fmtDate(vigenciaInicioParam)}`}
                      </Field>
                    )}
                    {numeroContratoParam && (
                      <Field label={numeroLabel(tipoContratoParam)} mono>{numeroContratoParam}</Field>
                    )}
                    {tipoContratoParam && <Field label="Tipo">{tipoContratoParam}</Field>}
                    {dataPubParam && <Field label="Publicado em">{fmtDate(dataPubParam)}</Field>}
                    {objetoParam && (
                      <Field label="Objeto">
                        <span className="text-[14px] leading-relaxed font-normal" style={{ color: MUTED }}>{objetoParam}</span>
                      </Field>
                    )}
                    <div className="py-3" style={{ borderTop: `1px solid ${LINE}` }}>
                      <p className="text-[11px]" style={{ color: MUTED, fontFamily: MONO }}>
                        fonte: PNCP{pncpParam ? ` · ${pncpParam}` : ""}
                      </p>
                    </div>
                    <div className="py-3 flex items-center justify-between" style={{ borderTop: `1px solid ${LINE}` }}>
                      <p className="text-[12px] font-semibold" style={{ color: ACTION }}>
                        Ver o histórico completo desse registro →
                      </p>
                      <p className="text-[11px] group-hover:underline" style={{ color: MUTED, fontFamily: MONO }}>
                        teste grátis · 7 dias
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-[15px] leading-relaxed max-w-lg" style={{ color: MUTED }}>
                  Seus dados de fornecedor foram localizados no Portal Nacional de Contratações Públicas.
                  Confirme ao lado para abrir seu painel de monitoramento.
                </p>
              )}

              {/* Vitrine — tudo que já mapeamos do CNPJ, antes de pedir qualquer coisa */}
              {preview && preview.registros.total > 1 && (
                <div className="mt-6 rounded-lg overflow-hidden" style={{ background: PANEL, border: `1px solid ${LINE}` }}>
                  <div className="px-5 py-3 flex items-center gap-2" style={{ borderBottom: `1px solid ${LINE}`, background: PANEL2 }}>
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: VERD }} />
                    <span className="text-[11px] font-medium" style={{ color: MUTED, fontFamily: MONO, letterSpacing: "0.06em" }}>
                      sua empresa no radar
                    </span>
                  </div>
                  <div className="px-5 py-4">
                    <p className="text-[15px] font-semibold" style={{ color: INK }}>
                      {preview.registros.total} registros encontrados
                      {preview.registros.valorTotal > 0 && (
                        <> · <span style={{ color: VERD }}>R$ {preview.registros.valorTotal.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}</span> no total</>
                      )}
                      {preview.registros.orgaos > 1 && (
                        <> · {preview.registros.orgaos} órgãos diferentes</>
                      )}
                    </p>
                    <div>
                      {preview.registros.items.map((r, i) => (
                        <div key={i} className="py-2.5 flex items-baseline justify-between gap-4" style={{ borderTop: `1px solid ${LINE}` }}>
                          {/* blur-gate: 1º registro prova que é real; os demais
                              ficam borrados até o signup — o valor vira moeda */}
                          <div className="min-w-0" style={i > 0 ? { filter: "blur(4px)", userSelect: "none" } : undefined} aria-hidden={i > 0}>
                            <p className="text-[13px] font-medium truncate" style={{ color: INK }}>
                              {docLabel(r.tipo)} — {r.orgao ?? "órgão público"}
                            </p>
                            <p className="text-[11px]" style={{ color: MUTED, fontFamily: MONO }}>
                              {r.dataPublicacao ? fmtDate(r.dataPublicacao) : ""}{r.numero ? ` · Nº ${r.numero}` : ""}
                            </p>
                          </div>
                          {r.valor != null && r.valor > 0 && (
                            <p className="text-[13px] font-semibold shrink-0" style={{ color: VERD, fontFamily: MONO, ...(i > 0 ? { filter: "blur(4px)", userSelect: "none" } : {}) }} aria-hidden={i > 0}>
                              R$ {r.valor.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}
                            </p>
                          )}
                        </div>
                      ))}
                      {preview.registros.total > preview.registros.items.length && (
                        <div
                          className="py-2.5 flex items-center gap-2 cursor-pointer"
                          style={{ borderTop: `1px solid ${LINE}` }}
                          onClick={() => goToForm("radar")}
                          role="button"
                        >
                          <Lock className="w-3.5 h-3.5" style={{ color: ACTION }} />
                          <p className="text-[12px]" style={{ color: MUTED }}>
                            <span style={{ color: INK }}>+{preview.registros.total - preview.registros.items.length} registros</span> com vigências, saldos e aditivos — <span className="underline" style={{ color: ACTION }}>desbloquear grátis</span>
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {preview && preview.pca.total > 0 && (
                <div className="mt-4 rounded-lg overflow-hidden" style={{ background: "rgba(240,122,10,0.06)", border: "1px solid rgba(240,122,10,0.25)" }}>
                  <div className="px-5 py-3 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(240,122,10,0.2)" }}>
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: ACTION }} />
                    <span className="text-[11px] font-medium" style={{ color: ACTION, fontFamily: MONO, letterSpacing: "0.06em" }}>
                      plano de contratações anual · seu segmento
                    </span>
                  </div>
                  <div className="px-5 py-4">
                    <p className="text-[15px] font-semibold mb-1" style={{ color: INK }}>
                      {preview.pca.total} itens que órgãos planejam comprar
                    </p>
                    <p className="text-[12px] mb-2" style={{ color: MUTED }}>
                      Compras planejadas antes de virarem edital — quem chega cedo, disputa menos.
                    </p>
                    <div>
                      {preview.pca.items.map((p, i) => (
                        <div key={i} className="py-2.5 flex items-baseline justify-between gap-4" style={{ borderTop: "1px solid rgba(240,122,10,0.15)" }}>
                          <div className="min-w-0" style={i > 0 ? { filter: "blur(4px)", userSelect: "none" } : undefined} aria-hidden={i > 0}>
                            <p className="text-[13px] font-medium truncate" style={{ color: INK }}>{p.descricao}</p>
                            <p className="text-[11px]" style={{ color: MUTED, fontFamily: MONO }}>
                              {p.orgao}{p.uf ? ` · ${p.uf}` : ""}{p.dataDesejada ? ` · previsto: ${p.dataDesejada}` : ""}
                            </p>
                          </div>
                          {p.valor > 0 && (
                            <p className="text-[13px] font-semibold shrink-0" style={{ color: ACTION, fontFamily: MONO, ...(i > 0 ? { filter: "blur(4px)", userSelect: "none" } : {}) }} aria-hidden={i > 0}>
                              R$ {p.valor.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}
                            </p>
                          )}
                        </div>
                      ))}
                      {preview.pca.total > preview.pca.items.length && (
                        <div className="py-2.5 flex items-center gap-2" style={{ borderTop: "1px solid rgba(240,122,10,0.15)" }}>
                          <Lock className="w-3.5 h-3.5" style={{ color: ACTION }} />
                          <p className="text-[12px]" style={{ color: MUTED }}>
                            <span style={{ color: INK }}>+{preview.pca.total - preview.pca.items.length} itens de PCA</span> bloqueados até criar sua conta
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Inteligência competitiva — o que o email não mostra.
                  Teaser real (contagem + R$ do segmento) com nomes e
                  preços trancados: é o "tudo" que o CTA prometeu. */}
              {preview?.concorrentes && preview.concorrentes.total > 0 && (
                <div className="mt-4 rounded-lg overflow-hidden" style={{ background: PANEL, border: `1px solid ${LINE}` }}>
                  <div className="px-5 py-3 flex items-center gap-2" style={{ borderBottom: `1px solid ${LINE}`, background: PANEL2 }}>
                    <Lock className="w-3.5 h-3.5" style={{ color: ACTION }} />
                    <span className="text-[11px] font-medium" style={{ color: MUTED, fontFamily: MONO, letterSpacing: "0.06em" }}>
                      inteligência competitiva · seu segmento
                    </span>
                  </div>
                  <div className="px-5 py-4">
                    <p className="text-[15px] font-semibold mb-1" style={{ color: INK }}>
                      {preview.concorrentes.total} fornecedores venceram no seu segmento
                      {preview.concorrentes.valorTotal > 0 && (
                        <> · <span style={{ color: VERD }}>R$ {preview.concorrentes.valorTotal.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}</span> disputados</>
                      )}
                    </p>
                    {/* Linhas reais do banco — nome vem mascarado do servidor
                        ("M████ LTDA"); valor real borrado via CSS */}
                    {preview.concorrentes.items.map((c, i) => (
                      <div key={i} className="py-2.5 flex items-baseline justify-between gap-4" style={{ borderTop: `1px solid ${LINE}` }}>
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium truncate" style={{ color: INK, fontFamily: MONO, letterSpacing: "0.02em" }}>
                            {c.nome}
                          </p>
                          <p className="text-[11px]" style={{ color: MUTED, fontFamily: MONO }}>
                            {c.tipo ?? "Registro"} · órgão bloqueado
                          </p>
                        </div>
                        {c.valor != null && c.valor > 0 && (
                          <p className="text-[13px] font-semibold shrink-0" style={{ color: VERD, fontFamily: MONO, filter: "blur(5px)", userSelect: "none" }} aria-hidden>
                            R$ {c.valor.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}
                          </p>
                        )}
                      </div>
                    ))}
                    <p
                      className="pt-3 text-[12px] cursor-pointer"
                      style={{ color: MUTED, borderTop: `1px solid ${LINE}` }}
                      onClick={() => goToForm("concorrentes")}
                      role="button"
                    >
                      Nomes, preços praticados e órgãos — <span className="underline font-semibold" style={{ color: ACTION }}>desbloquear grátis</span> pra ver quem está ganhando de você e por quanto.
                    </p>
                  </div>
                </div>
              )}

              <div className="mt-8 flex flex-wrap gap-x-8 gap-y-3 text-[12px]" style={{ color: MUTED, fontFamily: MONO }}>
                {/* Números conferidos no PncpContratoCache em 18/10/2026:
                    168.155 contratos, 49.334 fornecedores, 6.443 órgãos.
                    Estavam defasados ("53.000+ · 4.200+") — subestimavam o
                    acervo pela metade. Arredondados para baixo de propósito:
                    é claim verificável por qualquer um via API do PNCP. */}
                <span><span style={{ color: INK }}>160.000+</span> contratos indexados</span>
                <span><span style={{ color: INK }}>6.400+</span> órgãos mapeados</span>
                <span><span style={{ color: INK }}>49.000+</span> fornecedores analisados</span>
              </div>
            </div>

            {/* Formulário — passwordless, só confirmar.
                Com token inválido/expirado o signup cairia num 400 genérico —
                então o formulário só renderiza quando o token resolveu. */}
            <div ref={formPanelRef} className="rounded-lg p-6 sm:p-7 lg:sticky lg:top-8 min-w-0" style={{ background: PANEL, border: `1px solid ${LINE}` }}>
              {nomeFornParam ? (
                <>
                  <h2 className="text-[19px] font-semibold mb-1" style={{ color: INK, fontFamily: DISPLAY }}>Desbloquear seus dados</h2>
                  <p className="text-[13px] mb-6" style={{ color: MUTED }}>
                    Confirme seu e-mail para liberar os registros completos, concorrentes do seu segmento e os itens de PCA.
                  </p>
                  <div className="rounded-md p-4 mb-6" style={{ background: "rgba(240,122,10,0.08)", border: "1px solid rgba(240,122,10,0.25)" }}>
                    <p className="text-[11px] font-medium mb-2" style={{ color: ACTION, fontFamily: MONO, letterSpacing: "0.05em" }}>
                      fornecedor homologado · fonte: PNCP
                    </p>
                    <p className="text-[15px] font-semibold" style={{ color: INK }}>{nomeFornParam}</p>
                    {cnpjFornParam && <p className="text-[12px] mt-1" style={{ color: MUTED, fontFamily: MONO }}>CNPJ {cnpjFornParam}</p>}
                    {cnaeFornParam && <p className="text-[12px] mt-1" style={{ color: MUTED }}>{cnaeFornParam}</p>}
                  </div>
                </>
              ) : (
                <>
                  <h2 className="text-[19px] font-semibold mb-1" style={{ color: INK, fontFamily: DISPLAY }}>Ativar meu painel</h2>
                  <p className="text-[13px] mb-6" style={{ color: MUTED }}>Confirme seu e-mail e veja o que monitoramos do seu segmento.</p>
                </>
              )}

              <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
                {error && (
                  <div className="rounded-md px-4 py-3 text-[13px]" style={{ background: "rgba(179,38,30,0.12)", border: "1px solid rgba(179,38,30,0.35)", color: "#ff9d94" }}>
                    {error}
                    {emailJaCadastrado && (
                      <p className="mt-2">
                        <Link
                          href={`/login?redirect=${encodeURIComponent("/welcome")}`}
                          className="font-semibold underline"
                          style={{ color: INK }}
                        >
                          Fazer login com este e-mail →
                        </Link>
                      </p>
                    )}
                  </div>
                )}

                {/* Mostra o email que será usado — deixa claro que é 1 clique */}
                {emailFornParam && !emailEditable ? (
                  <button
                    type="button"
                    onClick={() => setEmailEditable(true)}
                    className="w-full rounded-md p-3.5 text-left transition-colors"
                    style={{ background: PANEL2, border: `1px solid ${LINE}` }}
                  >
                    <p className="text-[11px] font-medium mb-1" style={{ color: MUTED, fontFamily: MONO, letterSpacing: "0.05em" }}>os próximos alertas chegam em</p>
                    <p className="text-[14px] font-semibold" style={{ color: INK }}>{emailInput || emailFornParam}</p>
                    <p className="text-[11px] mt-1.5 underline" style={{ color: ACTION }}>Usar outro e-mail</p>
                  </button>
                ) : (
                  <div className="space-y-1.5">
                    <label className="block text-[12px] font-medium" style={{ color: MUTED, fontFamily: MONO, letterSpacing: "0.04em" }}>
                      e-mail da conta
                    </label>
                    <Input
                      type="email"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="seu@empresa.com.br"
                      required
                      className="h-11 border-white/10 text-[14px] placeholder:text-[#525b70] focus:border-[#f07a0a] focus-visible:ring-1 focus-visible:ring-[#f07a0a]"
                      style={{ background: PANEL2, color: INK }}
                    />
                    {emailFornParam && (
                      <p className="text-[11px]" style={{ color: MUTED }}>
                        Sugerido pelo cadastro público do contrato — você pode alterar.
                      </p>
                    )}
                  </div>
                )}

                <p className="text-[12px] text-center leading-relaxed" style={{ color: MUTED }}>
                  7 dias grátis · sem cartão — depois <s>R$197</s> <span style={{ color: "#f07a0a", fontWeight: 700 }}>R$97/mês</span> ou <span style={{ color: "#f07a0a", fontWeight: 700 }}>R$780/ano</span> (Black Friday, até 30/11), cancele em 1 clique
                  {preview && preview.registros.total > 1
                    ? <> — libera seus {preview.registros.total} registros{preview.concorrentes ? ", os concorrentes do segmento" : ""} e os alertas diários</>
                    : " — libera seus registros completos e alertas diários"}
                </p>

                <button
                  type="submit"
                  disabled={loading || tokenLoading}
                  className="w-full h-12 flex items-center justify-center gap-2 rounded-md text-[15px] font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                  style={{ background: ACTION, boxShadow: "0 8px 24px -8px rgba(240,122,10,0.5)" }}
                >
                  {loading ? (
                    <>
                      <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Criando sua conta...
                    </>
                  ) : emailFornParam && !emailEditable ? (
                    <>Desbloquear meus dados <ArrowRight className="w-4 h-4" /></>
                  ) : (
                    <>Continuar <ArrowRight className="w-4 h-4" /></>
                  )}
                </button>

                <p className="text-[11px] text-center leading-relaxed" style={{ color: MUTED }}>
                  Ao continuar, você cria uma conta e aceita os{" "}
                  <Link href="/termos" className="underline" style={{ color: INK }}>Termos de Uso</Link> e a{" "}
                  <Link href="/privacidade" className="underline" style={{ color: INK }}>Política de Privacidade</Link>.
                </p>
              </form>

              <div className="mt-5 pt-4 text-center" style={{ borderTop: `1px solid ${LINE}` }}>
                <p className="text-[11px] inline-flex items-center gap-1.5" style={{ color: MUTED }}>
                  <CheckCircle className="w-3 h-3" style={{ color: VERD }} />
                  Dados protegidos. Não enviamos spam. Cancelamento a qualquer momento.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Falar com especialista — Tawk no site ou WhatsApp direto.
            WhatsApp carrega o contexto do lead na mensagem pré-preenchida. */}
        {!tokenError && !tokenLoading && (
          <div className="mt-12 text-center">
            <p className="text-[13px] mb-3" style={{ color: MUTED }}>Tem dúvidas antes de começar?</p>
            <div className="flex items-center justify-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== "undefined" && (window as any).Tawk_API?.toggle) {
                    (window as any).Tawk_API.toggle();
                  }
                }}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-md text-[13px] font-semibold transition-colors hover:bg-white/5"
                style={{ color: INK, border: `1px solid ${LINE}` }}
              >
                Falar com especialista
              </button>
              {waConvite && (
                <a
                  href={waConvite}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-md text-[13px] font-semibold transition-colors hover:bg-white/5"
                  style={{ color: VERD, border: `1px solid rgba(56,217,169,0.35)` }}
                >
                  Chamar no WhatsApp
                </a>
              )}
            </div>
          </div>
        )}
      </main>

      {/* CTA fixo mobile — o form fica depois da vitrine no scroll; sem isso
          o botão de conversão só aparece no fim da página */}
      {!tokenError && !tokenLoading && emailFornParam && !emailEditable && !loading && (
        <div
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 px-4 pt-3"
          style={{
            paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 14px)",
            background: "linear-gradient(transparent, rgba(1,29,58,0.97) 45%)",
          }}
        >
          <button
            type="button"
            onClick={() => {
              if (!emailInput && emailFornParam) setEmailInput(emailFornParam);
              formRef.current?.requestSubmit();
            }}
            className="w-full h-12 flex items-center justify-center gap-2 rounded-md text-[15px] font-bold text-white"
            style={{ background: ACTION, boxShadow: "0 8px 24px -4px rgba(240,122,10,0.55)" }}
          >
            Ativar meu painel <ArrowRight className="w-4 h-4" />
          </button>
          <p className="mt-1.5 text-center text-[10px]" style={{ color: MUTED }}>
            7 dias grátis · usa {emailInput || emailFornParam}
          </p>
        </div>
      )}
    </div>
  );
}

export default function ConvitePage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#033872" }}>
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-t-transparent rounded-full animate-spin mx-auto mb-4" style={{ borderColor: "#38d9a9", borderTopColor: "transparent" }} />
          <p className="text-[13px]" style={{ color: "#8a93a8" }}>Carregando...</p>
        </div>
      </div>
    }>
      <ConviteContent />
    </Suspense>
  );
}

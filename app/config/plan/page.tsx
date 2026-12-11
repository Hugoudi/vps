"use client";

import { useEffect, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Check, Shield, Zap, Lock, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { trackActivity } from "@/lib/funnel-tracking";
import { useWaLink, waMessage } from "@/lib/whatsapp";

type OrgPlan = "FREE" | "PROFESSIONAL" | "EMPRESARIAL" | "PERSONALIZADO" | "PRO";
type OrgStatus = "TRIAL" | "ACTIVE" | "SUSPENDED" | "CANCELLED";
type Period = "monthly" | "annual";

type OrgInfo = {
  name: string;
  plan: OrgPlan;
  status: OrgStatus;
  trialEndsAt: string | null;
  maxUsers: number;
  maxBids: number;
  bfPromo?: boolean;
};

const BF_END = new Date(new Date().getFullYear(), 10, 30, 23, 59, 59, 999);
const BF_PRICES = { monthly: 97, annual: 65, annualTotal: 780 };

// ─── Planos ───────────────────────────────────────────────────────────────────

// ─── Planos alinhados com o site público ─────────────────────────────────────
const PLANS = [
  {
    key: "PROFESSIONAL" as const,
    name: "Profissional",
    monthly: 197,
    annual: 157,
    annualTotal: 1884,
    users: "Até 3 usuários",
    profile: "Empresa que participa ativamente de licitações",
    cta: "Assinar Profissional",
    highlight: true,
    features: [
      "Até 3 usuários",
      "Busca nos principais portais de licitações",
      "Monitor PNCP (palavras-chave ilimitadas)",
      "Análise de editais com IA (20 por mês)",
      "Montagem de propostas em PDF",
      "Parecer jurídico com IA",
      "Catálogo de preços de mercado",
      "Certidões digitais",
      "Declarações e impugnações automáticas",
      "Alertas por e-mail e Telegram",
      "Licitações salvas ilimitadas",
      "Monitor de chat do pregão",
      "Suporte prioritário por chat",
      "Bônus e treinamento",
    ],
    missing: ["ATAs", "Empenhos", "Módulo Financeiro"],
    valueProp: "Menos que 1 taxa BLL (R$ 600) por mês",
    badge: "MAIS POPULAR",
  },
  {
    key: "EMPRESARIAL" as const,
    name: "Empresarial",
    monthly: 397,
    annual: 317,
    annualTotal: 3804,
    users: "Até 10 usuários",
    profile: "Time dedicado — gestão completa pós-licitação",
    cta: "Assinar Empresarial",
    highlight: false,
    features: [
      "Até 10 usuários",
      "Tudo do Profissional",
      "Análise de editais com IA (150 por mês)",
      "ATAs de Registro de Preço",
      "Empenhos e Contratos",
      "Módulo Financeiro / BI",
      "Inteligência de mercado",
      "Benchmark de preços por região",
      "Relatórios personalizados",
      "Monitor de chat do pregão",
      "Suporte prioritário (4h)",
      "Bônus e treinamento",
    ],
    missing: ["CNPJs ilimitados", "Prompts personalizados", "Gerente de conta"],
    valueProp: "Equivalente a 1 taxa BLL/mês — para quem ganha 1+ contrato/mês",
    badge: "MELHOR CUSTO-BENEFÍCIO",
  },
  {
    key: "PERSONALIZADO" as const,
    name: "Personalizado",
    monthly: 797,
    annual: 637,
    annualTotal: 7644,
    users: "Usuários ilimitados",
    profile: "Consultoria gerenciando múltiplos CNPJs",
    cta: "Falar com vendas",
    highlight: false,
    // "API pública" e "White-label" foram REMOVIDOS: canUsePublicApi e
    // canUseWhiteLabel existem em lib/plan-gates.ts mas nunca são chamadas,
    // whiteLabelEnabled é false em lib/feature-flags.ts e
    // app/admin/whitelabel/page.tsx é uma lista de TODOs. Vender o que não
    // existe é o risco que mais destrói confiança no momento do pagamento —
    // e aqui é o plano mais caro, onde o cliente mais confere.
    features: [
      "Usuários ilimitados",
      "Tudo do Empresarial",
      "CNPJs ilimitados (multi-empresa)",
      "Prompts personalizados por cliente",
      "SLA dedicado + suporte WhatsApp",
      "Gerente de conta exclusivo",
      "Bônus e treinamento",
    ],
    missing: [],
    valueProp: "Para consultorias que faturam R$50k+/mês",
    badge: "ENTERPRISE+",
  },
] as const;

const PLAN_LABELS: Record<string, string> = {
  FREE: "Gratuito",
  PROFESSIONAL: "Profissional",
  EMPRESARIAL: "Empresarial",
  PERSONALIZADO: "Personalizado",
};

function isPaidActive(plan: OrgPlan, status: OrgStatus) {
  return (
    ["PROFESSIONAL", "EMPRESARIAL", "PERSONALIZADO"].includes(plan) &&
    status === "ACTIVE"
  );
}

function daysLeft(dateStr: string | null): number | null {
  if (!dateStr) return null;
  return Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86400000);
}

// ─── Componente principal ─────────────────────────────────────────────────────

function PlanPageContent() {
  const [org, setOrg] = useState<OrgInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<Period>("monthly");
  const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const searchParams = useSearchParams();
  const paymentStatus = searchParams.get("payment");
  const expiredParam = searchParams.get("expired");
  const wa = useWaLink(waMessage({ empresa: org?.name, origem: "página de planos" }));

  useEffect(() => {
    const loadMe = () =>
      fetch("/api/auth/me")
        .then((r) => r.json())
        .then((data) => {
          if (data.organization) setOrg(data.organization);
          else if (!data.user) window.location.href = "/signup";
        });

    // Voltou do checkout do MP: confirma no MP se o webhook já refletiu.
    // Se pagamento approved mas org não ACTIVE, o sync-payment corrige agora.
    const waitSync =
      paymentStatus === "success" || paymentStatus === "pending"
        ? fetch("/api/billing/sync-payment", { method: "POST" }).catch(() => null)
        : Promise.resolve();

    waitSync.finally(() => loadMe().finally(() => setLoading(false)));

    trackActivity("checkout:viewed", {
      paymentStatus: paymentStatus ?? undefined,
      expired: expiredParam ?? undefined,
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleUpgrade(planKey: string) {
    setCheckoutLoading(planKey);
    setCheckoutError(null);
    trackActivity("checkout:clicked", { plan: planKey, period, method: "preference" });
    try {
      const res = await fetch("/api/billing/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: planKey, period }),
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let data: any = {};
      try { data = await res.json(); } catch { /* empty */ }
      if (res.status === 401) { window.location.href = "/signup"; return; }
      if (!res.ok) {
        trackActivity("checkout:error", { plan: planKey, method: "preference", reason: data.error ?? "http_error", status: res.status });
        setCheckoutError(data.error ?? "Erro ao iniciar checkout.");
        return;
      }
      if (data.url) window.location.href = data.url;
      else {
        trackActivity("checkout:error", { plan: planKey, method: "preference", reason: "no_url" });
        setCheckoutError("URL de pagamento não retornada.");
      }
    } catch {
      trackActivity("checkout:error", { plan: planKey, method: "preference", reason: "network" });
      setCheckoutError("Erro de conexão. Tente novamente.");
    } finally {
      setCheckoutLoading(null);
    }
  }

  async function handlePixOnetime(planKey: string) {
    setCheckoutLoading(`${planKey}-pix`);
    setCheckoutError(null);
    trackActivity("checkout:clicked", { plan: planKey, period: "annual", method: "pix_onetime" });
    try {
      const res = await fetch("/api/billing/checkout-onetime-mp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: planKey }),
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let data: any = {};
      try { data = await res.json(); } catch { /* empty */ }
      if (res.status === 401) { window.location.href = "/signup"; return; }
      if (!res.ok) {
        trackActivity("checkout:error", { plan: planKey, method: "pix_onetime", reason: data.error ?? "http_error", status: res.status });
        setCheckoutError(data.error ?? "Erro ao iniciar checkout.");
        return;
      }
      if (data.url) window.location.href = data.url;
      else {
        trackActivity("checkout:error", { plan: planKey, method: "pix_onetime", reason: "no_url" });
        setCheckoutError("URL de pagamento não retornada.");
      }
    } catch {
      trackActivity("checkout:error", { plan: planKey, method: "pix_onetime", reason: "network" });
      setCheckoutError("Erro de conexão. Tente novamente.");
    } finally {
      setCheckoutLoading(null);
    }
  }

  async function handleUpgradeMp(planKey: string) {
    trackActivity("checkout:clicked", { plan: planKey, period, method: "mp_brick" });
    window.location.href = `/checkout/${planKey.toLowerCase()}?period=${period}`;
  }

  async function handlePixOnetimeMp(planKey: string) {
    trackActivity("checkout:clicked", { plan: planKey, period: "annual", method: "mp_brick_pix" });
    window.location.href = `/checkout/${planKey.toLowerCase()}?period=annual`;
  }

  async function handlePortal() {
    if (!confirm("Deseja cancelar sua assinatura? O plano permanecerá ativo até o fim do período já pago.")) {
      return;
    }
    setCheckoutLoading("portal");
    setCheckoutError(null);
    try {
      const res = await fetch("/api/billing/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let data: any = {};
      try { data = await res.json(); } catch { /* empty */ }
      if (!res.ok) {
        setCheckoutError(data.error ?? "Erro ao cancelar assinatura.");
        return;
      }
      window.location.reload();
    } catch {
      setCheckoutError("Erro de conexão. Tente novamente.");
    } finally {
      setCheckoutLoading(null);
    }
  }

  const currentPlan = org?.plan ?? "FREE";
  const currentStatus = org?.status ?? "TRIAL";
  const isActive = isPaidActive(currentPlan, currentStatus);
  const days = org?.trialEndsAt ? daysLeft(org.trialEndsAt) : null;

  return (
    <div className="py-10 px-4">
      <div className="max-w-6xl mx-auto">

        {/* Header */}
        <div className="text-center mb-10">
          <span className="inline-block text-xs font-bold uppercase tracking-widest bg-blue-50 text-blue-600 px-3 py-1 rounded-full mb-4">
            Planos e preços
          </span>
          <h1 className="text-3xl font-black text-slate-900 mb-2" style={{ letterSpacing: "-0.02em" }}>
            Escolha o plano ideal para sua operação
          </h1>
          <p className="text-slate-500 text-sm">Cancele quando quiser. Sem multa, sem burocracia.</p>
        </div>

        {/* Banners */}
        {expiredParam === "true" && (
          <div className="mb-6 bg-amber-50 border border-amber-300 rounded-xl px-4 py-4 text-sm text-amber-900 text-center font-medium">
            <p className="font-bold text-base mb-1">Seu período de teste expirou</p>
            <p>Escolha um plano abaixo e reative na hora — pagamento por cartão ou Pix.</p>
          </div>
        )}
        {!loading && currentStatus === "TRIAL" && days !== null && days >= 0 && (
          <div className="mb-6 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-800 text-center font-medium">
             Experimente —{" "}
            {days === 0 ? "último dia!" : `${days} dia${days !== 1 ? "s" : ""} restante${days !== 1 ? "s" : ""}`}
          </div>
        )}
        {!loading && currentStatus === "TRIAL" && days !== null && days < 0 && (
          <div className="mb-6 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800 text-center font-medium">
             Seus 7 dias acabaram. Assine um plano para continuar usando.
          </div>
        )}
        {!loading && currentStatus === "SUSPENDED" && (
          <div className="mb-6 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800 text-center font-medium">
             Sua conta está suspensa. Assine um plano para reativar o acesso.
          </div>
        )}
        {!loading && currentStatus === "CANCELLED" && (
          <div className="mb-6 bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-sm text-slate-800 text-center font-medium">
             Sua assinatura foi cancelada. Escolha um plano abaixo para reativar sua conta.
          </div>
        )}
        {paymentStatus === "success" && (
          <div className="mb-6 rounded-xl bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-800 font-medium text-center">
             Pagamento realizado! Seu plano foi atualizado.
          </div>
        )}
        {paymentStatus === "cancel" && (
          <div className="mb-6 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-800 font-medium text-center">
            Pagamento cancelado. Nenhum valor foi cobrado.
          </div>
        )}
        {checkoutError && (
          <div className="mb-6 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800 font-medium text-center">
             {checkoutError}
          </div>
        )}

        {/* Assinante ativo */}
        {isActive && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-8 mb-8 text-center">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-green-100 mb-4">
              <Check className="w-7 h-7 text-green-600" />
            </div>
            <h2 className="text-xl font-bold text-slate-900 mb-1">
              Você está no plano {PLAN_LABELS[currentPlan] ?? currentPlan}
            </h2>
            <p className="text-slate-500 text-sm mb-6">
              Gerencie ou faça upgrade da sua assinatura abaixo.
            </p>
            <button
              onClick={handlePortal}
              disabled={checkoutLoading === "portal"}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold bg-slate-900 text-white hover:bg-slate-800 transition"
            >
              {checkoutLoading === "portal" ? "Redirecionando…" : "Gerenciar assinatura"}
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Toggle mensal / anual */}
        {!isActive && (
          <div className="flex justify-center mb-8">
            <div className="inline-flex items-center bg-white border border-slate-200 rounded-full p-1 shadow-sm">
              <button
                onClick={() => setPeriod("monthly")}
                className={cn(
                  "px-5 py-2 rounded-full text-sm font-semibold transition-all",
                  period === "monthly" ? "bg-blue-600 text-white shadow" : "text-slate-500 hover:text-slate-700"
                )}
              >
                Mensal
              </button>
              <button
                onClick={() => setPeriod("annual")}
                className={cn(
                  "px-5 py-2 rounded-full text-sm font-semibold transition-all flex items-center gap-2",
                  period === "annual" ? "bg-blue-600 text-white shadow" : "text-slate-500 hover:text-slate-700"
                )}
              >
                Anual
                <span className={cn(
                  "text-xs font-bold px-2 py-0.5 rounded-full",
                  period === "annual" ? "bg-white/20 text-white" : "bg-green-100 text-green-700"
                )}>
                  -20%
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Grid 4 planos */}
        {!isActive && (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 mb-8">
            {PLANS.map((plan) => {
              const bfEligible = new Date() <= BF_END && org?.status !== "ACTIVE" && plan.key === "EMPRESARIAL";
              const price = period === "annual" ? plan.annual : plan.monthly;
              // Só plano EFETIVAMENTE pago (ACTIVE) bloqueia o CTA — antes,
              // qualquer plan gravado no org (inclusive o pré-pagamento que
              // nunca concluiu) desabilitava os botões e matava o retry.
              const isCurrentPlan = currentStatus === "ACTIVE" && currentPlan === plan.key;

              return (
                <div
                  key={plan.key}
                  className={cn(
                    "relative flex flex-col rounded-2xl border p-6 transition-all",
                    plan.highlight
                      ? "bg-gradient-to-b from-slate-900 to-blue-950 border-blue-700 shadow-2xl shadow-blue-950/30"
                      : "bg-white border-slate-200 shadow-sm"
                  )}
                >
                  {plan.highlight && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-yellow-400 text-slate-900 text-[11px] font-bold px-4 py-1 rounded-full shadow whitespace-nowrap">
                      Mais popular
                    </div>
                  )}
                  {isCurrentPlan && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-green-500 text-white text-[11px] font-bold px-4 py-1 rounded-full shadow whitespace-nowrap">
                      Plano atual (em teste)
                    </div>
                  )}

                  <p className={cn(
                    "text-xs font-bold uppercase tracking-widest mb-1",
                    plan.highlight ? "text-blue-300" : "text-slate-400"
                  )}>
                    {plan.name}
                  </p>
                  <p className={cn(
                    "text-xs mb-4 leading-snug min-h-[2.5rem]",
                    plan.highlight ? "text-blue-300" : "text-slate-500"
                  )}>
                    {plan.profile}
                  </p>

                  {/* Preço */}
                  <div className="mb-1">
                    {bfEligible ? (
                      <>
                        <span className="block text-[11px] font-bold text-yellow-600 mb-1">
                          BLACK FRIDAY · até 30/11
                        </span>
                        <span className="text-lg font-bold text-slate-400 line-through mr-2">
                          R${price}
                        </span>
                        <span className="text-4xl font-black leading-none text-yellow-600">
                          R${period === "annual" ? BF_PRICES.annual : BF_PRICES.monthly}
                        </span>
                        <span className="text-sm font-normal ml-1 text-slate-500">
                          /mês
                        </span>
                        <p className="text-[11px] text-slate-400 mt-1">
                          {period === "annual" ? "R$780 cobrados por ano" : "Oferta BF · 10 análises IA/mês"}
                        </p>
                      </>
                    ) : price !== null ? (
                      <>
                        <span className={cn(
                          "text-4xl font-black leading-none",
                          plan.highlight ? "text-white" : "text-slate-900"
                        )}>
                          R${price}
                        </span>
                        <span className={cn(
                          "text-sm font-normal ml-1",
                          plan.highlight ? "text-blue-300" : "text-slate-500"
                        )}>
                          /mês
                        </span>
                      </>
                    ) : (
                      <span className={cn(
                        "text-2xl font-black leading-none",
                        plan.highlight ? "text-white" : "text-slate-900"
                      )}>
                        Sob consulta
                      </span>
                    )}
                  </div>
                  <p className={cn(
                    "text-xs mb-5",
                    plan.highlight ? "text-blue-400" : "text-slate-400"
                  )}>
                    {period === "annual" && plan.annualTotal
                      ? `12x R$${plan.annual.toFixed(2).replace(".",",")} — R$${plan.annualTotal.toLocaleString("pt-BR")}/ano`
                      : plan.users}
                  </p>

                  {/* CTA */}
                  <button
                    onClick={() => {
                      handleUpgrade(plan.key);
                    }}
                    disabled={!!checkoutLoading || isCurrentPlan}
                    className={cn(
                      "w-full py-3 rounded-xl text-sm font-black transition mb-2 flex items-center justify-center gap-1",
                      plan.highlight
                        ? "bg-yellow-400 text-slate-900 hover:bg-yellow-300 shadow-lg shadow-yellow-500/30"
                        : "bg-slate-900 text-white hover:bg-slate-800",
                      (!!checkoutLoading || isCurrentPlan) && "opacity-60 cursor-not-allowed"
                    )}
                  >
                    {checkoutLoading === plan.key
                      ? "Redirecionando…"
                      : isCurrentPlan
                      ? "Em teste"
                      : `Experimente 7 dias — ${plan.cta}`}
                    {!checkoutLoading && !isCurrentPlan && <ChevronRight className="w-4 h-4" />}
                  </button>

                  {/* Pix à vista (somente anual) */}
                  {period === "annual" && !isCurrentPlan && (
                    <button
                      onClick={() => handlePixOnetime(plan.key)}
                      disabled={!!checkoutLoading}
                      className={cn(
                        "w-full py-2 rounded-xl text-xs font-bold transition mb-2 flex items-center justify-center gap-1 border",
                        plan.highlight
                          ? "border-green-400 text-green-400 hover:bg-green-400/10"
                          : "border-green-600 text-green-600 hover:bg-green-50"
                      )}
                    >
                      {checkoutLoading === `${plan.key}-pix` ? "Redirecionando…" : `Pagar à vista com Pix — R$ ${plan.annualTotal?.toLocaleString("pt-BR")}`}
                    </button>
                  )}

                  {/* Mercado Pago */}
                  {!isCurrentPlan && (
                    <button
                      onClick={() => handleUpgradeMp(plan.key)}
                      disabled={!!checkoutLoading}
                      className={cn(
                        "w-full py-2 rounded-xl text-xs font-bold transition mb-2 flex items-center justify-center gap-1 border",
                        plan.highlight
                          ? "border-blue-400 text-blue-400 hover:bg-blue-400/10"
                          : "border-blue-600 text-blue-600 hover:bg-blue-50"
                      )}
                    >
                      {checkoutLoading === `${plan.key}-mp` ? "Redirecionando…" : `Cartão via Mercado Pago — R$ ${period === "annual" ? plan.annualTotal?.toLocaleString("pt-BR") : price.toLocaleString("pt-BR")}/mês`}
                    </button>
                  )}

                  {period === "annual" && !isCurrentPlan && (
                    <button
                      onClick={() => handlePixOnetimeMp(plan.key)}
                      disabled={!!checkoutLoading}
                      className={cn(
                        "w-full py-2 rounded-xl text-xs font-bold transition mb-5 flex items-center justify-center gap-1 border",
                        plan.highlight
                          ? "border-cyan-400 text-cyan-400 hover:bg-cyan-400/10"
                          : "border-cyan-600 text-cyan-600 hover:bg-cyan-50"
                      )}
                    >
                      {checkoutLoading === `${plan.key}-pix-mp` ? "Redirecionando…" : `Pix à vista Mercado Pago — R$ ${plan.annualTotal?.toLocaleString("pt-BR")}`}
                    </button>
                  )}

                  {/* Features incluídas */}
                  <ul className="space-y-2 flex-1">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <div className={cn(
                          "flex-shrink-0 w-4 h-4 rounded-full flex items-center justify-center mt-0.5",
                          plan.highlight ? "bg-blue-700" : "bg-green-100"
                        )}>
                          <Check className={cn("w-2.5 h-2.5", plan.highlight ? "text-green-300" : "text-green-600")} />
                        </div>
                        <span className={cn("text-xs leading-snug", plan.highlight ? "text-blue-100" : "text-slate-600")}>
                          {f}
                        </span>
                      </li>
                    ))}
                    {/* Features não incluídas */}
                    {plan.missing.map((f) => (
                      <li key={f} className="flex items-start gap-2 opacity-35">
                        <div className="flex-shrink-0 w-4 h-4 rounded-full bg-slate-100 flex items-center justify-center mt-0.5">
                          <span className="text-[9px] text-slate-400">✕</span>
                        </div>
                        <span className={cn("text-xs leading-snug line-through", plan.highlight ? "text-blue-300" : "text-slate-400")}>
                          {f}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}

        {/* Trust badges */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 mb-4">
          <div className="flex flex-col sm:flex-row items-center justify-center gap-6 text-sm text-slate-600">
            <div className="flex items-center gap-2.5">
              <Shield className="w-5 h-5 text-green-500 shrink-0" />
              <span><strong>Profissional:</strong> experimente 7 dias</span>
            </div>
            <div className="hidden sm:block w-px h-5 bg-slate-200" />
            <div className="flex items-center gap-2.5">
              <Zap className="w-5 h-5 text-blue-500 shrink-0" />
              <span><strong>Empresarial+:</strong> experimente 7 dias, cartão só cobrado depois</span>
            </div>
            <div className="hidden sm:block w-px h-5 bg-slate-200" />
            <div className="flex items-center gap-2.5">
              <Lock className="w-5 h-5 text-slate-400 shrink-0" />
              <span>Pagamento <strong>100% seguro</strong> via Mercado Pago</span>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-400 text-center">
          Dúvidas sobre planos ou pagamento?{" "}
          {wa && (
            <>
              <a
                href={wa}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-green-600 hover:text-green-700"
              >
                Chame no WhatsApp
              </a>
              {" · "}
            </>
          )}
          <a href="mailto:comercial@liciteagora.com.br" className="underline hover:text-slate-600">
            comercial@liciteagora.com.br
          </a>
        </p>

      </div>
    </div>
  );
}

export default function PlanPage() {
  return (
    <Suspense>
      <PlanPageContent />
    </Suspense>
  );
}


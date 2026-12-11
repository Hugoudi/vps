"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import Image from "next/image";
import { Check, ChevronLeft, Lock, Shield, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import { trackActivity } from "@/lib/funnel-tracking";

declare global {
  interface Window {
    MercadoPago: any;
  }
}

type Period = "monthly" | "annual";

const PLAN_INFO: Record<string, {
  name: string;
  monthly: number;
  annual: number;
  annualTotal: number;
  features: string[];
  color: string;
  highlight: boolean;
}> = {
  PROFESSIONAL: {
    name: "Profissional",
    monthly: 197,
    annual: 157,
    annualTotal: 1884,
    color: "from-blue-700 to-blue-950",
    highlight: true,
    features: ["Até 3 usuários", "Monitor PNCP ilimitado", "Análise de edital com IA — 20/mês", "Montagem de propostas", "Certidões digitais", "Alertas por Telegram", "Suporte prioritário"],
  },
  EMPRESARIAL: {
    name: "Empresarial",
    monthly: 397,
    annual: 317,
    annualTotal: 3804,
    color: "from-indigo-700 to-indigo-950",
    highlight: false,
    features: ["Até 10 usuários", "ATAs de Registro de Preço", "Empenhos e Contratos", "Módulo Financeiro / BI", "Monitor de chat do pregão"],
  },
  PERSONALIZADO: {
    name: "Personalizado",
    monthly: 797,
    annual: 637,
    annualTotal: 7644,
    color: "from-purple-700 to-purple-950",
    highlight: false,
    features: ["Usuários ilimitados", "Multi-CNPJ", "API pública", "White-label", "SLA dedicado + suporte via chat"],
  },
};

export default function CheckoutPage() {
  const params      = useParams();
  const searchParams = useSearchParams();
  const router      = useRouter();

  const planKey   = ((params?.plan as string) ?? "PROFESSIONAL").toUpperCase();
  const period    = (searchParams.get("period") ?? "monthly") as Period;
  const planInfo  = PLAN_INFO[planKey];

  const brickRef          = useRef<HTMLDivElement>(null);
  const brickController   = useRef<any>(null);
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState<string | null>(null);
  const [sdkReady, setSdkReady]   = useState(false);
  const [pix, setPix] = useState<{ qr: string | null; qr64: string | null; ticket: string | null; paymentId: string | null } | null>(null);
  const [copied, setCopied] = useState(false);
  const [orgName, setOrgName]     = useState<string | null>(null);
  const [bfPrice, setBfPrice]     = useState<number | null>(null);
  const [isBf, setIsBf]           = useState(false);

  // Busca nome da empresa para exibir no resumo
  useEffect(() => {
    trackActivity("checkout:viewed", { plan: planKey, period });
    fetch("/api/settings/empresa")
      .then((r) => r.json())
      .then((d) => { if (d.razaoSocial) setOrgName(d.razaoSocial); })
      .catch(() => {});
  }, []);

  const price = planInfo ? (period === "annual" ? planInfo.annualTotal : planInfo.monthly) : 0;

  // Carrega SDK do Mercado Pago
  useEffect(() => {
    if (document.getElementById("mp-sdk")) { setSdkReady(true); return; }
    const script = document.createElement("script");
    script.id  = "mp-sdk";
    script.src = "https://sdk.mercadopago.com/js/v2";
    script.onload = () => setSdkReady(true);
    script.onerror = () => {
      trackActivity("checkout:error", { plan: planKey, period, source: "mp_brick", reason: "sdk_load_error" });
      setError("Falha ao carregar SDK do Mercado Pago.");
      setLoading(false);
    };
    document.head.appendChild(script);
  }, []);

  // Inicializa o Brick quando SDK estiver pronto
  useEffect(() => {
    if (!sdkReady || !planInfo) return;

    let cancelled = false;

    async function init() {
      setLoading(true);
      setError(null);

      try {
        const res  = await fetch("/api/billing/checkout-mp-preference", {
          method:  "POST",
          headers: { "Content-Type": "application/json" },
          body:    JSON.stringify({ plan: planKey, period }),
        });
        const data = await res.json();
        if (!res.ok || !data.preferenceId) {
          trackActivity("checkout:error", { plan: planKey, period, source: "mp_brick", reason: data.error ?? "no_preference", status: res.status });
          setError(data.error ?? "Erro ao iniciar pagamento.");
          setLoading(false);
          return;
        }

        if (cancelled) return;

        if (data.isBf) {
          setIsBf(true);
          setBfPrice(typeof data.price === "number" ? data.price : null);
        }
        const brickAmount = typeof data.price === "number" ? data.price : price;

        const publicKey = process.env.NEXT_PUBLIC_MP_PUBLIC_KEY;
        if (!publicKey) {
          trackActivity("checkout:error", { plan: planKey, period, source: "mp_brick", reason: "missing_public_key" });
          setError("Configuração de pagamento incompleta."); setLoading(false); return;
        }

        const mp = new window.MercadoPago(publicKey, { locale: "pt-BR" });
        const bricks = mp.bricks();

        if (brickController.current) {
          await brickController.current.unmount();
          brickController.current = null;
        }

        brickController.current = await bricks.create("payment", "mp-payment-brick", {
          initialization: {
            amount: brickAmount,
          },
          customization: {
            paymentMethods: {
              creditCard: "all",
              debitCard:  "all",
              ticket:     "all",
              bankTransfer: "all", // Pix
              maxInstallments: period === "annual" ? 12 : 1,
            },
            visual: {
              style: {
                theme: "default",
                customVariables: {
                  baseColor:          "#1e40af",
                  baseColorFirstVariant:  "#1d4ed8",
                  baseColorSecondVariant: "#2563eb",
                  errorColor:         "#dc2626",
                  successColor:       "#16a34a",
                  fontSizeExtraSmall:     "12px",
                  fontSizeSmall:          "14px",
                  fontSizeMedium:         "16px",
                  borderRadiusSmall:      "8px",
                  borderRadiusMedium:     "12px",
                  borderRadiusLarge:      "16px",
                  fontWeightNormal:   "400",
                  fontWeightSemiBold: "600",
                  formInputsTextTransform: "capitalize",
                },
              },
            },
          },
          callbacks: {
            onReady: () => {
              setLoading(false);
              trackActivity("checkout:brick_ready", { plan: planKey, period });
            },
            onError: (err: any) => {
              console.error("[MP Brick]", err);
              trackActivity("checkout:error", { plan: planKey, period, source: "mp_brick", reason: "brick_error" });
              setError("Erro no formulário de pagamento.");
              setLoading(false);
            },
            onSubmit: ({ selectedPaymentMethod, formData }: any) => {
              trackActivity("payment:submitted", { plan: planKey, period, method: selectedPaymentMethod });
              return new Promise<any>((resolve, reject) => {
                fetch("/api/billing/process-mp-payment", {
                  method:  "POST",
                  headers: { "Content-Type": "application/json" },
                  body:    JSON.stringify({ formData, plan: planKey, period }),
                })
                  .then((r) => r.json())
                  .then((d) => {
                    if (d.ok && d.status === "approved") {
                      trackActivity("payment:approved", { plan: planKey, period });
                      router.push("/checkout/success");
                      resolve(undefined);
                    } else if (d.ok && (d.status === "pending" || d.status === "in_process")) {
                      trackActivity("payment:pending", { plan: planKey, period, status: d.status });
                      setPix({ qr: d.qr_code ?? null, qr64: d.qr_code_base64 ?? null, ticket: d.ticket_url ?? null, paymentId: d.paymentId ?? null });
                      resolve(undefined);
                    } else {
                      trackActivity("payment:rejected", { plan: planKey, period, reason: d.error ?? d.status ?? "rejected" });
                      setError(d.error ?? "Pagamento não aprovado.");
                      resolve(undefined);
                    }
                  })
                  .catch(reject);
              });
            },
          },
        });
      } catch (e: any) {
        if (!cancelled) {
          trackActivity("checkout:error", { plan: planKey, period, source: "mp_brick", reason: "brick_init_error" });
          setError(e?.message ?? "Erro inesperado.");
          setLoading(false);
        }
      }
    }

    init();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sdkReady, planKey, period]);

  // Pix/boleto pendente: confere o status DO PAGAMENTO no MP e libera o acesso
  // só quando ele aprova — olhar o status da org daria falso positivo em orgs
  // que já estão ACTIVE renovando o plano.
  useEffect(() => {
    if (!pix?.paymentId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const started = Date.now();
    const check = async () => {
      if (stopped) return;
      try {
        const r = await fetch(`/api/billing/payment-status?id=${pix.paymentId}`).then((x) => x.json());
        if (r?.status === "approved") {
          trackActivity("payment:approved", { plan: planKey, period, via: "pix_poll" });
          router.push("/checkout/success");
          return;
        }
      } catch {}
      if (Date.now() - started < 30 * 60 * 1000) timer = setTimeout(check, 6000);
    };
    check().catch(() => {});
    return () => { stopped = true; clearTimeout(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pix]);

  if (!planInfo) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-slate-500">Plano não encontrado.</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-2 max-w-5xl mx-auto">
        <button
          onClick={() => router.push("/config/plan")}
          className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800 transition"
        >
          <ChevronLeft className="w-4 h-4 shrink-0" />
          Voltar aos planos
        </button>
        <Image src="/logo_light.png" alt="LiciteAgora" width={120} height={40} className="h-7 w-auto object-contain shrink-0" />
        <div className="flex items-center gap-1.5 text-xs text-slate-500">
          <Lock className="w-3.5 h-3.5 text-green-500 shrink-0" />
          Pagamento seguro
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 py-8 grid grid-cols-1 md:grid-cols-5 gap-8">

        {/* Resumo do plano */}
        <div className="md:col-span-2">
          <div className={cn("rounded-2xl bg-gradient-to-b p-6 text-white shadow-lg", planInfo.color)}>
            {planInfo.highlight && (
              <span className="inline-block text-[11px] font-bold bg-yellow-400 text-slate-900 px-3 py-0.5 rounded-full mb-3">
                MAIS POPULAR
              </span>
            )}
            <p className="text-xs font-bold uppercase tracking-widest text-white/60 mb-1">Plano</p>
            <h1 className="text-2xl font-black mb-1">{planInfo.name}</h1>
            <p className="text-white/70 text-sm mb-5">
              {period === "annual" ? "Cobrança anual" : "Cobrança mensal"}
            </p>

            {isBf && (
              <span className="inline-block text-[11px] font-bold bg-yellow-400 text-slate-900 px-3 py-0.5 rounded-full mb-3">
                BLACK FRIDAY · até 30/11
              </span>
            )}
            <div className="mb-5">
              {isBf && bfPrice != null ? (
                <>
                  <span className="text-lg font-bold text-white/50 line-through mr-2">
                    R${period === "annual" ? planInfo.annualTotal.toLocaleString("pt-BR") : planInfo.monthly}
                  </span>
                  <span className="text-4xl font-black text-yellow-300">
                    R${bfPrice.toLocaleString("pt-BR")}
                  </span>
                  <span className="text-white/60 text-sm ml-1">
                    {period === "annual" ? "/ano" : "/mês"}
                  </span>
                  <p className="text-white/70 text-xs mt-0.5">
                    Oferta Black Friday · análises de IA limitadas a 20/mês
                  </p>
                </>
              ) : (
                <>
                  <span className="text-4xl font-black">
                    R${period === "annual" ? planInfo.annualTotal.toLocaleString("pt-BR") : planInfo.monthly}
                  </span>
                  <span className="text-white/60 text-sm ml-1">
                    {period === "annual" ? "/ano" : "/mês"}
                  </span>
                  {period === "annual" && (
                    <p className="text-white/60 text-xs mt-0.5">
                      12x R${planInfo.annual}/mês · economia de 20%
                    </p>
                  )}
                </>
              )}
            </div>

            <ul className="space-y-2 mb-6">
              {planInfo.features.map((f) => (
                <li key={f} className="flex items-center gap-2 text-sm text-white/90">
                  <div className="w-4 h-4 rounded-full bg-white/20 flex items-center justify-center flex-shrink-0">
                    <Check className="w-2.5 h-2.5 text-white" />
                  </div>
                  {f}
                </li>
              ))}
            </ul>

            {orgName && (
              <div className="mb-4 bg-white/10 rounded-xl px-4 py-3">
                <p className="text-[10px] font-bold uppercase tracking-widest text-white/50 mb-0.5">Pagando como</p>
                <p className="text-sm font-semibold text-white truncate">{orgName}</p>
              </div>
            )}

            <div className="border-t border-white/20 pt-4 space-y-2">
              <div className="flex items-center gap-2 text-xs text-white/70">
                <Shield className="w-3.5 h-3.5" />
                Cancele quando quiser, sem multa
              </div>
              <div className="flex items-center gap-2 text-xs text-white/70">
                <Zap className="w-3.5 h-3.5" />
                Acesso imediato após confirmação
              </div>
              <div className="flex items-center gap-2 text-xs text-white/70">
                <Lock className="w-3.5 h-3.5" />
                Pagamento 100% seguro via Mercado Pago
              </div>
            </div>
          </div>

          {/* Toggle mensal/anual */}
          <div className="mt-4 flex gap-2">
            <button
              onClick={() => router.replace(`/checkout/${planKey.toLowerCase()}?period=monthly`)}
              className={cn(
                "flex-1 py-2 rounded-xl text-sm font-semibold border transition",
                period === "monthly"
                  ? "bg-blue-600 text-white border-blue-600"
                  : "bg-white text-slate-500 border-slate-200 hover:border-slate-300"
              )}
            >
              Mensal
            </button>
            <button
              onClick={() => router.replace(`/checkout/${planKey.toLowerCase()}?period=annual`)}
              className={cn(
                "flex-1 py-2 rounded-xl text-sm font-semibold border transition",
                period === "annual"
                  ? "bg-blue-600 text-white border-blue-600"
                  : "bg-white text-slate-500 border-slate-200 hover:border-slate-300"
              )}
            >
              Anual <span className="text-xs font-bold text-green-600 ml-1">-20%</span>
            </button>
          </div>
        </div>

        {/* Formulário de pagamento */}
        <div className="md:col-span-3">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
            <h2 className="text-lg font-bold text-slate-900 mb-1">Pagamento</h2>
            <p className="text-sm text-slate-500 mb-5">
              Escolha Pix, Cartão de crédito ou Boleto
            </p>

            {error && (
              <div className="mb-4 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700">
                {error}
              </div>
            )}

            {loading && (
              <div className="flex flex-col items-center py-12 gap-3">
                <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                <p className="text-sm text-slate-500">Carregando métodos de pagamento…</p>
              </div>
            )}

            {pix && (
              <div className="rounded-xl border border-green-200 bg-green-50 p-5 text-center">
                <p className="text-base font-bold text-slate-900 mb-1">
                  {pix.qr ? "Pague com Pix" : "Pagamento gerado"}
                </p>
                <p className="text-sm text-slate-600 mb-4">
                  {pix.qr
                    ? "Abra o app do seu banco, escolha Pix e leia o QR code ou use o código copia e cola."
                    : "Conclua o pagamento pelo link abaixo."}
                </p>
                {pix.qr64 && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`data:image/png;base64,${pix.qr64}`} alt="QR code Pix" className="mx-auto w-52 h-52 bg-white p-2 rounded-lg border border-slate-200" />
                )}
                {pix.qr && (
                  <div className="mt-4">
                    <input readOnly value={pix.qr} onFocus={(e) => e.currentTarget.select()} className="w-full text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-2" />
                    <button
                      type="button"
                      onClick={() => { navigator.clipboard?.writeText(pix.qr!).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2500); }).catch(() => {}); }}
                      className="mt-2 w-full rounded-lg bg-blue-700 text-white text-sm font-semibold py-2.5 hover:bg-blue-800 transition"
                    >
                      {copied ? "Código copiado!" : "Copiar código Pix"}
                    </button>
                  </div>
                )}
                {pix.ticket && (
                  <a href={pix.ticket} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm text-blue-700 underline">
                    Abrir comprovante / instruções do pagamento
                  </a>
                )}
                <p className="text-xs text-slate-500 mt-4">
                  Assim que o pagamento for confirmado, seu acesso é liberado automaticamente. Pode deixar esta página aberta.
                </p>
              </div>
            )}

            <div id="mp-payment-brick" ref={brickRef} className={pix ? "hidden" : ""} />

            {/* Selos de confiança */}
            <div className="mt-6 pt-5 border-t border-slate-100">
              <p className="text-xs text-slate-400 text-center mb-3">Pagamento processado com segurança</p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                  <svg className="w-4 h-4 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                  </svg>
                  <span className="text-xs font-semibold text-slate-600">SSL 256-bit</span>
                </div>
                <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                  <svg className="w-4 h-4 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                  </svg>
                  <span className="text-xs font-semibold text-slate-600">Mercado Pago</span>
                </div>
                <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                  <svg className="w-4 h-4 text-purple-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                  </svg>
                  <span className="text-xs font-semibold text-slate-600">LGPD Conforme</span>
                </div>
                <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                  <svg className="w-4 h-4 text-orange-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z" />
                  </svg>
                  <span className="text-xs font-semibold text-slate-600">PCI DSS</span>
                </div>
              </div>
              <p className="text-[11px] text-slate-400 text-center mt-3">
                Seus dados bancários nunca são armazenados em nossos servidores.
                Cancele quando quiser · Sem fidelidade.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Rodapé de confiança */}
      <footer className="border-t border-slate-200 bg-white mt-8">
        <div className="max-w-5xl mx-auto px-4 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-400">
          <span>© {new Date().getFullYear()} LiciteAgora · CNPJ 59.829.237/0001-22</span>
          <div className="flex gap-4">
            <a href="/privacidade" className="hover:text-slate-600">Política de Privacidade</a>
            <a href="/termos" className="hover:text-slate-600">Termos de Uso</a>
          </div>
        </div>
      </footer>
    </div>
  );
}

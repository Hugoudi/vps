"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Input } from "@/components/ui/input";
import { ArrowRight, Eye, EyeOff, Shield, CheckCircle } from "lucide-react";
import { Space_Grotesk, JetBrains_Mono } from "next/font/google";
import type { FunnelData } from "@/lib/funnel-tracking";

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

function trackSignupComplete(data: FunnelData & { hasBidAuto: boolean }) {
  if (typeof window !== "undefined") {
    import("@/lib/funnel-tracking").then(m => m.trackSignupComplete(data));
  }
}

function formatCnpj(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 14);
  if (digits.length <= 2) return digits;
  if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  if (digits.length <= 8) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
  if (digits.length <= 12) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

function formatWhatsapp(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 2) return digits.length ? `(${digits}` : digits;
  if (digits.length <= 7) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

const inputCls = "h-11 border-white/10 text-[14px] placeholder:text-[#525b70] focus:border-[#f07a0a] focus-visible:ring-1 focus-visible:ring-[#f07a0a]";

function SignupContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [form, setForm] = useState({ email: "", cnpj: "", whatsapp: "", password: "", confirmPassword: "" });
  const [showPw, setShowPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emailJaCadastrado, setEmailJaCadastrado] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [pubStats, setPubStats] = useState<{ contratosIndexados: number; orgaosCobertos: number } | null>(null);

  useEffect(() => {
    fetch("/api/public/stats")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d?.contratosIndexados > 0) setPubStats(d); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const tokenParam = searchParams.get("t");
    if (tokenParam) {
      // Preserva UTMs e demais parâmetros de atribuição no redirect
      const qs = searchParams.toString();
      router.replace(`/convite${qs ? `?${qs}` : ""}`);
      return;
    }
    // Vindo da consulta de CNPJ da landing: pré-preenche e atribui a origem
    const cnpjParam = searchParams.get("cnpj");
    const fromParam = searchParams.get("from");
    if (cnpjParam) {
      setForm((prev) => ({ ...prev, cnpj: formatCnpj(cnpjParam) }));
    }
    // signup:start só no primeiro gesto real — bots/preview renderizam a
    // página sem gerar pointerdown/keydown/focusin.
    let fired = false;
    const fireStart = () => {
      if (fired) return;
      fired = true;
      fetch("/api/funnel/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: "signup:start", stage: "acquisition",
          source: fromParam ?? "direct",
          data: { from: fromParam ?? undefined },
        }),
      }).catch(() => {});
    };
    window.addEventListener("pointerdown", fireStart, { once: true });
    window.addEventListener("keydown", fireStart, { once: true });
    window.addEventListener("focusin", fireStart, { once: true });
    return () => {
      window.removeEventListener("pointerdown", fireStart);
      window.removeEventListener("keydown", fireStart);
      window.removeEventListener("focusin", fireStart);
    };
  }, [searchParams, router]);

  useEffect(() => { setMounted(true); }, []);

  function handle(field: keyof typeof form) {
    return (e: React.ChangeEvent<HTMLInputElement>) => {
      let value = e.target.value;
      if (field === "cnpj") value = formatCnpj(value);
      setForm((prev) => ({ ...prev, [field]: value }));
    };
  }

  const handleWhatsapp = (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((prev) => ({ ...prev, whatsapp: formatWhatsapp(e.target.value) }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setEmailJaCadastrado(false);
    const zapDigits = form.whatsapp.replace(/\D/g, "");
    if (zapDigits.length > 0 && !(zapDigits.length === 11 && zapDigits[2] === "9")) {
      setError("Digite um celular com WhatsApp válido: (DDD) 9XXXX-XXXX. Telefone fixo não recebe os alertas.");
      return;
    }
    if (form.password.length < 8) {
      setError("A senha deve ter pelo menos 8 caracteres.");
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError("As senhas não coincidem.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "",
          email: form.email,
          whatsapp: form.whatsapp,
          acceptedTerms: true,
          password: form.password,
          confirmPassword: form.confirmPassword,
          cnpj: form.cnpj,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) setEmailJaCadastrado(true);
        setError(data.error ?? "Erro ao criar conta.");
        return;
      }
      trackSignupComplete({ hasBidAuto: false });
      window.location.href = "/welcome";
    } catch {
      setError("Erro de conexão. Tente novamente.");
    } finally {
      setLoading(false);
    }
  };

  const loadingScreen = (
    <div className="min-h-screen flex items-center justify-center" style={{ background: BG }}>
      <div className="text-center">
        <div className="w-8 h-8 border-2 border-t-transparent rounded-full animate-spin mx-auto mb-4" style={{ borderColor: VERD, borderTopColor: "transparent" }} />
        <p className="text-[13px]" style={{ color: MUTED, fontFamily: MONO }}>carregando...</p>
      </div>
    </div>
  );

  if (!mounted) return loadingScreen;

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10" style={{ background: BG }}>
      {/* grid sutil de fundo */}
      <div className="pointer-events-none fixed inset-0" style={{
        backgroundImage: `linear-gradient(${LINE} 1px, transparent 1px), linear-gradient(90deg, ${LINE} 1px, transparent 1px)`,
        backgroundSize: "72px 72px",
        opacity: 0.35,
        maskImage: "radial-gradient(ellipse 80% 60% at 50% 20%, black 30%, transparent 100%)",
        WebkitMaskImage: "radial-gradient(ellipse 80% 60% at 50% 20%, black 30%, transparent 100%)",
      }} />
      <div className="pointer-events-none fixed inset-0" style={{ background: "radial-gradient(ellipse 60% 40% at 50% -10%, rgba(56,217,169,0.07), transparent 70%)" }} />

      <div className="relative w-full max-w-md">
        <div className="mb-8 text-center">
          <Image
            src="/logo_oficial.png"
            alt="LiciteAgora"
            width={260}
            height={84}
            className="object-contain w-full max-w-[200px] h-auto mx-auto"
            priority
          />
        </div>

        <div className="rounded-lg p-6 sm:p-8" style={{ background: PANEL, border: `1px solid ${LINE}`, boxShadow: "0 32px 80px -24px rgba(0,0,0,0.6)" }}>
          <div className="mb-7">
            <h1 className="text-[22px] font-semibold" style={{ color: INK, fontFamily: DISPLAY, letterSpacing: "-0.015em" }}>Criar conta</h1>
            <p className="text-[13px] mt-1.5" style={{ color: MUTED }}>
              Monitore licitações, ATAs e empenhos do seu segmento.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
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

            <div className="space-y-1.5">
              <label className="block text-[12px] font-medium" style={{ color: MUTED, fontFamily: MONO, letterSpacing: "0.04em" }}>e-mail profissional</label>
              <Input
                type="email"
                value={form.email}
                onChange={handle("email")}
                placeholder="seu@empresa.com.br"
                required
                className={inputCls}
                style={{ background: PANEL2, color: INK }}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[12px] font-medium" style={{ color: MUTED, fontFamily: MONO, letterSpacing: "0.04em" }}>
                cnpj da empresa <span style={{ color: "#525b70" }}>(opcional — carrega seus contratos do PNCP)</span>
              </label>
              <Input
                value={form.cnpj}
                onChange={handle("cnpj")}
                placeholder="00.000.000/0000-00"
                className={inputCls}
                style={{ background: PANEL2, color: INK, fontFamily: MONO }}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[12px] font-medium" style={{ color: MUTED, fontFamily: MONO, letterSpacing: "0.04em" }}>
                celular com whatsapp <span style={{ color: "#525b70" }}>(seus alertas de edital chegam por aqui — só celular)</span>
              </label>
              <Input
                type="tel"
                value={form.whatsapp}
                onChange={handleWhatsapp}
                placeholder="(00) 00000-0000"
                className={inputCls}
                style={{ background: PANEL2, color: INK, fontFamily: MONO }}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[12px] font-medium" style={{ color: MUTED, fontFamily: MONO, letterSpacing: "0.04em" }}>crie uma senha</label>
              <div className="relative">
                <Input
                  type={showPw ? "text" : "password"}
                  value={form.password}
                  onChange={handle("password")}
                  placeholder="Mínimo 8 caracteres"
                  required
                  minLength={8}
                  className={`${inputCls} pr-10`}
                  style={{ background: PANEL2, color: INK }}
                />
                <button
                  type="button"
                  onClick={() => setShowPw(!showPw)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 transition-colors"
                  style={{ color: MUTED }}
                  tabIndex={-1}
                >
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[12px] font-medium" style={{ color: MUTED, fontFamily: MONO, letterSpacing: "0.04em" }}>confirme a senha</label>
              <div className="relative">
                <Input
                  type={showConfirmPw ? "text" : "password"}
                  value={form.confirmPassword}
                  onChange={handle("confirmPassword")}
                  placeholder="Digite a senha novamente"
                  required
                  minLength={8}
                  className={`${inputCls} pr-10`}
                  style={{ background: PANEL2, color: INK }}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPw(!showConfirmPw)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 transition-colors"
                  style={{ color: MUTED }}
                  tabIndex={-1}
                >
                  {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 flex items-center justify-center gap-2 rounded-md text-[15px] font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{ background: ACTION, boxShadow: "0 8px 24px -8px rgba(240,122,10,0.5)" }}
            >
              {loading ? (
                <>
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Criando sua conta...
                </>
              ) : (
                <>Ver minhas oportunidades <ArrowRight className="w-4 h-4" /></>
              )}
            </button>

            <p className="text-[11px] text-center leading-relaxed" style={{ color: MUTED }}>
              Ao continuar, você aceita os{" "}
              <Link href="/termos" className="underline" style={{ color: INK }}>Termos</Link> e a{" "}
              <Link href="/privacidade" className="underline" style={{ color: INK }}>Privacidade</Link>.
            </p>
          </form>

          <div className="mt-7 pt-5" style={{ borderTop: `1px solid ${LINE}` }}>
            <div className="grid grid-cols-3 gap-3 text-center mb-4" style={{ fontFamily: MONO }}>
              <div>
                <p className="text-[15px] font-semibold" style={{ color: INK }}>
                  {pubStats ? pubStats.contratosIndexados.toLocaleString("pt-BR") : "—"}
                </p>
                <p className="text-[10px]" style={{ color: MUTED }}>contratos PNCP</p>
              </div>
              <div>
                <p className="text-[15px] font-semibold" style={{ color: INK }}>
                  {pubStats ? pubStats.orgaosCobertos.toLocaleString("pt-BR") : "—"}
                </p>
                <p className="text-[10px]" style={{ color: MUTED }}>órgãos mapeados</p>
              </div>
              <div>
                <p className="text-[15px] font-semibold" style={{ color: INK }}>7 dias</p>
                <p className="text-[10px]" style={{ color: MUTED }}>grátis</p>
              </div>
            </div>
            <div className="flex items-center justify-center gap-5 text-[11px]" style={{ color: MUTED }}>
              <span className="flex items-center gap-1.5">
                <Shield className="w-3 h-3" style={{ color: VERD }} />
                SSL seguro
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle className="w-3 h-3" style={{ color: VERD }} />
                Dados oficiais
              </span>
            </div>
          </div>
        </div>

        <div className="mt-7 text-center text-[13px]">
          <p style={{ color: MUTED }}>
            Já tem conta?{" "}
            <Link href="/login" className="font-semibold hover:underline" style={{ color: INK }}>
              Entrar
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#033872" }}>
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-t-transparent rounded-full animate-spin mx-auto mb-4" style={{ borderColor: "#38d9a9", borderTopColor: "transparent" }} />
          <p className="text-[13px]" style={{ color: "#8a93a8" }}>Carregando...</p>
        </div>
      </div>
    }>
      <SignupContent />
    </Suspense>
  );
}

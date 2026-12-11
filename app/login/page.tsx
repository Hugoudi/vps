"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import Script from "next/script";
import { useSearchParams } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Shield, Lock, Mail, HelpCircle } from "lucide-react";

type TurnstileApi = {
  render: (el: HTMLElement, opts: object) => string;
  reset: (id: string) => void;
};

const IS_DEV = process.env.NODE_ENV === "development";
const SITE_KEY =
  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "0x4AAAAAACz02kYWw7BJJTiv";

function LoginContent() {
  const searchParams = useSearchParams();
  const redirectParam = searchParams.get("redirect");
  // magic=expired|invalid: veio de um link de email morto (consumido ou
  // substituído por email mais novo). `e` traz o email para pré-preencher.
  const magicReason = searchParams.get("magic");
  const magicEmail = searchParams.get("e") ?? "";

  const [username, setUsername] = useState(magicEmail);
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cfToken, setCfToken] = useState<string | null>(null);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendSent, setResendSent] = useState(false);
  const widgetRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);

  const getTurnstile = useCallback((): TurnstileApi | null => {
    if (typeof window === "undefined") return null;
    return (window as Window & { turnstile?: TurnstileApi }).turnstile ?? null;
  }, []);

  const renderWidget = useCallback(() => {
    if (IS_DEV) {
      setCfToken("dev-token-bypass");
      return;
    }
    if (!widgetRef.current || widgetIdRef.current) return;
    const w = getTurnstile();
    if (!w) return;
    widgetIdRef.current = w.render(widgetRef.current, {
      sitekey: SITE_KEY,
      theme: "light",
      callback: (token: string) => setCfToken(token),
      "expired-callback": () => setCfToken(null),
      "error-callback": () => setCfToken(null),
    });
  }, [getTurnstile]);

  useEffect(() => { renderWidget(); }, [renderWidget]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, cfTurnstileToken: cfToken }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Email ou senha incorretos.");
        const w = getTurnstile();
        if (widgetIdRef.current && w) { w.reset(widgetIdRef.current); setCfToken(null); }
        return;
      }

      if (data.orgStatus === "SUSPENDED" || data.orgStatus === "CANCELLED" || data.expiredTrial) {
        window.location.href = "/config/plan?expired=true";
        return;
      }

      if (data.mustSetPassword) {
        window.location.href = "/welcome?setPassword=1";
        return;
      }

      // Só permite redirects internos — evita open redirect (?redirect=https://...)
      const redirectUrl =
        redirectParam && redirectParam.startsWith("/") && !redirectParam.startsWith("//")
          ? redirectParam
          : "/";
      window.location.href = redirectUrl;
    } catch {
      setError("Não foi possível conectar. Tente novamente.");
    } finally {
      setLoading(false);
    }
  };

  const handleResendLink = async () => {
    if (!username || resendLoading) return;
    setResendLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/magic/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: username }),
      });
      if (res.ok) {
        setResendSent(true);
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "Não foi possível enviar. Tente novamente.");
      }
    } catch {
      setError("Não foi possível conectar. Tente novamente.");
    } finally {
      setResendLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#1c3572] px-4 py-10">
      {!IS_DEV && (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js"
          strategy="lazyOnload"
          onLoad={renderWidget}
        />
      )}

      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="mb-6 text-center">
          <Image
            src="/logo_oficial.png"
            alt="LiciteAgora"
            width={260}
            height={84}
            className="object-contain w-full max-w-[220px] sm:max-w-[260px] h-auto mx-auto"
            priority
          />
        </div>

        {/* Card */}
        <div className="bg-white rounded-2xl shadow-2xl p-6 sm:p-8 border border-slate-100">
          <div className="mb-6 text-center">
            <h1 className="text-xl font-bold text-slate-900">Acesse sua conta</h1>
            <p className="text-sm text-slate-500 mt-1">
              Gerencie contratos, ATAs e empenhos em um só lugar.
            </p>
          </div>

          {(magicReason === "expired" || magicReason === "invalid") && (
            <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              {resendSent ? (
                <p>
                  Se esse e-mail estiver cadastrado, enviamos um novo link de acesso.
                  Confira a caixa de entrada (e o spam) — não precisa de senha.
                </p>
              ) : (
                <>
                  <p className="font-semibold">Esse link já foi usado ou expirou.</p>
                  <p className="mt-1 mb-3">
                    Sem problema — enviamos outro para o seu e-mail, sem precisar de senha:
                  </p>
                  <button
                    type="button"
                    onClick={handleResendLink}
                    disabled={resendLoading || !username}
                    className="w-full h-10 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-semibold text-sm transition-colors"
                  >
                    {resendLoading ? "Enviando..." : "Me envie um novo link de acesso"}
                  </button>
                </>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-1.5">
              <label htmlFor="email" className="block text-sm font-medium text-slate-700">
                E-mail
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <Input
                  id="email"
                  type="email"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="seu@empresa.com.br"
                  required
                  autoComplete="email"
                  className="h-11 pl-10 bg-slate-50 border-slate-200 focus:bg-white focus:border-blue-500 focus-visible:ring-1 focus-visible:ring-blue-500 text-slate-900"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="password" className="block text-sm font-medium text-slate-700">
                  Senha
                </label>
                <Link
                  href="/forgot-password"
                  className="text-xs text-slate-500 hover:text-[#1c3572] transition-colors"
                >
                  Esqueceu a senha?
                </Link>
              </div>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Digite sua senha"
                  required
                  autoComplete="current-password"
                  className="h-11 pl-10 bg-slate-50 border-slate-200 focus:bg-white focus:border-blue-500 focus-visible:ring-1 focus-visible:ring-blue-500 text-slate-900"
                />
              </div>
            </div>

            {error && (
              <div className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-lg px-4 py-3">
                {error}
              </div>
            )}

            {!IS_DEV && <div ref={widgetRef} className="flex justify-center" />}

            <Button
              type="submit"
              className="w-full h-11 bg-[#1c3572] hover:bg-[#15296a] text-white font-semibold text-sm transition-colors shadow-md"
              disabled={loading}
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                  Entrando...
                </span>
              ) : (
                "Entrar"
              )}
            </Button>
          </form>

          <div className="mt-6 pt-6 border-t border-slate-100">
            <div className="flex items-center justify-center gap-4 text-[11px] text-slate-400">
              <span className="flex items-center gap-1">
                <Shield className="w-3 h-3" />
                Conexão criptografada
              </span>
              <span className="flex items-center gap-1">
                <Lock className="w-3 h-3" />
                SSL Seguro
              </span>
            </div>
          </div>
        </div>

        <div className="mt-6 text-center text-sm space-y-3">
          <p className="text-white/80">
            Não tem conta?{" "}
            <Link href="/signup" className="font-semibold text-white hover:underline">
              Criar conta
            </Link>
          </p>
          <p>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined" && (window as any).Tawk_API?.toggle) {
                  (window as any).Tawk_API.toggle();
                }
              }}
              className="inline-flex items-center gap-1.5 text-xs text-white/70 hover:text-white transition-colors"
            >
              <HelpCircle className="w-3 h-3" />
              Problemas para acessar? Fale com o suporte
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginContent />
    </Suspense>
  );
}

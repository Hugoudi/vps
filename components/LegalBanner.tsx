"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const STORAGE_KEY = "liciteagora-legal-accepted-v1";
// Páginas com consentimento inline no formulário — o banner fixo cobriria o CTA
const HIDDEN_PATHS = ["/signup", "/login", "/convite"];

export function LegalBanner() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (HIDDEN_PATHS.some(p => pathname?.startsWith(p))) return;
    try {
      const accepted = localStorage.getItem(STORAGE_KEY);
      if (!accepted) setVisible(true);
    } catch {
      setVisible(true);
    }
  }, [pathname]);

  const accept = () => {
    try {
      localStorage.setItem(STORAGE_KEY, new Date().toISOString());
    } catch {}
    setVisible(false);
  };

  if (!visible || HIDDEN_PATHS.some(p => pathname?.startsWith(p))) return null;

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label="Aviso de Termos e Política de Privacidade"
      className="fixed inset-x-0 bottom-0 z-[60] px-4 pb-4"
    >
      <div
        className="mx-auto max-w-5xl rounded-2xl border bg-white/95 backdrop-blur shadow-[0_8px_30px_rgba(28,53,114,0.18)]"
        style={{ borderColor: "#dbe4f0" }}
      >
        <div className="flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <p className="text-sm text-gray-600 leading-relaxed">
            Usamos cookies essenciais para o funcionamento da plataforma. Ao continuar, você concorda
            com nossos{" "}
            <Link href="/termos" className="font-medium underline" style={{ color: "#f07a0a" }}>
              Termos de Uso
            </Link>{" "}
            e{" "}
            <Link href="/privacidade" className="font-medium underline" style={{ color: "#f07a0a" }}>
              Política de Privacidade
            </Link>
            . Seus dados são tratados em conformidade com a LGPD.
          </p>
          <button
            onClick={accept}
            className="shrink-0 rounded-xl px-5 py-2.5 text-sm font-semibold text-white transition-colors"
            style={{ background: "#1c3572" }}
          >
            Entendi e aceito
          </button>
        </div>
      </div>
    </div>
  );
}

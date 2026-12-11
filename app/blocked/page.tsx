"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { trackActivity } from "@/lib/funnel-tracking";
import { useWaLink, waMessage } from "@/lib/whatsapp";

export default function BlockedPage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    trackActivity("paywall:viewed", { reason: "suspended_or_expired" });
  }, []);
  const wa = useWaLink(waMessage({ origem: "trial expirado" }));

  async function handleSubscribe() {
    setLoading(true);
    setError(null);
    // O Brick aceita cartão, Pix e boleto numa tela só — o botão prometia
    // "cartão ou Pix" mas /api/billing/subscribe (PreApproval) é só cartão.
    // checkout:clicked = intent; o Brick rastreia submitted/rejected.
    trackActivity("checkout:clicked", { plan: "PROFESSIONAL", period: "monthly", method: "mp_brick", origem: "blocked" });
    window.location.href = "/checkout/professional";
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 to-slate-100 p-4">
      <div className="max-w-md w-full text-center space-y-6">
        {/* Ícone */}
        <div className="mx-auto w-20 h-20 rounded-2xl bg-red-100 flex items-center justify-center text-4xl">
          🔒
        </div>

        {/* Mensagem principal */}
        <div className="space-y-2">
          <h1 className="text-2xl font-bold text-slate-800">Acesso suspenso</h1>
          <p className="text-slate-500 leading-relaxed">
            Seu período de teste expirou ou sua conta foi suspensa.
            Para continuar usando o LiciteAgora, reative sua assinatura.
          </p>
        </div>

        {/* Plano destaque + CTA direto pro checkout */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3 text-left">
          <div className="flex items-center justify-between py-1">
            <div>
              <p className="font-semibold text-sm text-slate-800">Profissional</p>
              <p className="text-xs text-slate-500">Até 3 usuários · IA + Propostas</p>
            </div>
            <span className="font-bold text-slate-800">R$197<span className="text-xs font-normal text-slate-500">/mês</span></span>
          </div>
          <button
            onClick={handleSubscribe}
            disabled={loading}
            className="block w-full py-3 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold rounded-xl transition-colors text-sm text-center"
          >
            {loading ? "Abrindo pagamento…" : "Reativar agora — cartão ou Pix →"}
          </button>
          {error && <p className="text-xs text-red-600 text-center">{error}</p>}
          <p className="text-[11px] text-slate-400 text-center">Pagamento pelo Mercado Pago · sem fidelidade, cancele quando quiser</p>
        </div>

        {/* Outras opções */}
        <div className="flex flex-col gap-3">
          <Link
            href="/config/plan"
            className="block w-full py-3 px-4 bg-white hover:bg-slate-50 text-slate-700 font-medium rounded-xl border border-slate-200 transition-colors text-sm"
          >
            Ver todos os planos
          </Link>
          {wa && (
            <a
              href={wa}
              target="_blank"
              rel="noopener noreferrer"
              className="block w-full py-3 px-4 bg-white hover:bg-slate-50 text-slate-700 font-medium rounded-xl border border-slate-200 transition-colors text-sm"
            >
              Tirar dúvida no WhatsApp
            </a>
          )}
        </div>

        {/* Suporte */}
        <p className="text-xs text-slate-400">
          Já pagou? Aguarde alguns minutos e{" "}
          <Link href="/" className="underline hover:text-slate-600">
            tente novamente
          </Link>
          . Se o problema persistir, entre em contato com o suporte.
        </p>
      </div>
    </div>
  );
}

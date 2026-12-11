"use client";

import { Lock } from "lucide-react";
import { useState } from "react";
import Link from "next/link";

type RequiredPlan = "PROFESSIONAL" | "EMPRESARIAL" | "PERSONALIZADO";

const PLAN_LABELS: Record<RequiredPlan, string> = {
  PROFESSIONAL:  "Profissional",
  EMPRESARIAL:   "Empresarial",
  PERSONALIZADO: "Personalizado",
};

interface PaywallBlockProps {
  /** Texto descritivo da feature bloqueada */
  tabLabel?: string;
  /** Plano mínimo necessário para acesso. Default: LICITANTE */
  requiredPlan?: RequiredPlan;
}

export function PaywallBlock({ tabLabel, requiredPlan = "PROFESSIONAL" }: PaywallBlockProps) {
  const [isRedirecting, setIsRedirecting] = useState(false);
  const planName = PLAN_LABELS[requiredPlan];

  const handleUpgrade = async () => {
    if (isRedirecting) return;
    setIsRedirecting(true);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: requiredPlan }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.url) {
        window.location.href = data.url;
        return;
      }
    } catch {
      // fallback
    }
    window.location.href = "/config/plan";
  };

  return (
    <div className="flex flex-col items-center justify-center py-16 px-6 text-center bg-gradient-to-b from-slate-50 to-white rounded-lg border border-slate-200">
      <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center mb-4">
        <Lock className="w-6 h-6 text-blue-600" />
      </div>
      <h3 className="text-base font-semibold text-slate-800 mb-1">
        {tabLabel
          ? `"${tabLabel}" disponível no plano ${planName}`
          : `Disponível no plano ${planName}`}
      </h3>
      <p className="text-sm text-slate-500 mb-4 max-w-sm">
        Faça upgrade para desbloquear este recurso.
      </p>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={handleUpgrade}
          disabled={isRedirecting}
          className="px-4 py-2 rounded-lg text-sm font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition"
        >
          {isRedirecting ? "Redirecionando…" : `Assinar plano ${planName}`}
        </button>
        <Link
          href="/config/plan"
          className="px-4 py-2 rounded-lg text-sm font-medium border border-slate-200 text-slate-600 hover:bg-slate-50 transition"
        >
          Ver todos os planos
        </Link>
      </div>
    </div>
  );
}

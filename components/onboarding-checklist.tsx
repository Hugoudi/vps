"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Circle, ChevronUp, ChevronDown, X, Rocket } from "lucide-react";

interface OnboardingStep {
  id: string;
  title: string;
  description: string;
  href: string;
  done: boolean;
}

interface OnboardingData {
  dismissed: boolean;
  steps: OnboardingStep[];
  completedCount: number;
  totalCount: number;
}

export default function OnboardingChecklist() {
  const [data, setData] = useState<OnboardingData | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    fetch("/api/onboarding")
      .then((r) => r.json())
      .then((d: OnboardingData) => {
        if (!d.dismissed && Array.isArray(d.steps)) setData(d);
      })
      .catch(() => {});
  }, []);

  const dismiss = async () => {
    setData(null);
    await fetch("/api/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "dismiss" }),
    });
  };

  if (!data) return null;

  // Se todos os passos foram concluídos, oferece dispensar automaticamente
  const allDone = data.completedCount === data.totalCount;
  const progress = Math.round((data.completedCount / data.totalCount) * 100);

  return (
    <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 w-[calc(100vw-2rem)] max-w-xs sm:w-80 rounded-xl shadow-2xl border border-slate-200 bg-white overflow-hidden">
      {/* Header */}
      <div
        className="flex items-center justify-between px-4 py-3 bg-[#1c3572] cursor-pointer select-none"
        onClick={() => setCollapsed((v) => !v)}
      >
        <div className="flex items-center gap-2">
          <Rocket className="w-4 h-4 text-white/80 shrink-0" />
          <span className="text-sm font-semibold text-white">
            {allDone ? "Tudo pronto! 🎉" : "Primeiros passos"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-white/70 font-medium">
            {data.completedCount}/{data.totalCount}
          </span>
          {collapsed ? (
            <ChevronUp className="w-4 h-4 text-white/70" />
          ) : (
            <ChevronDown className="w-4 h-4 text-white/70" />
          )}
          <button
            onClick={(e) => { e.stopPropagation(); dismiss(); }}
            className="ml-1 text-white/60 hover:text-white transition-colors"
            title="Dispensar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Barra de progresso */}
      {!collapsed && (
        <div className="h-1 bg-slate-100">
          <div
            className="h-full bg-[#c8963e] transition-all duration-500"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}

      {/* Steps */}
      {!collapsed && (
        <div className="divide-y divide-slate-100">
          {data.steps.map((step, idx) => (
            <Link
              key={step.id}
              href={step.href}
              className={`flex items-start gap-3 px-4 py-3 transition-colors ${
                step.done
                  ? "opacity-60 cursor-default pointer-events-none"
                  : "hover:bg-slate-50"
              }`}
            >
              {/* Ícone de check ou número */}
              <div className="mt-0.5 shrink-0">
                {step.done ? (
                  <CheckCircle2 className="w-5 h-5 text-green-500" />
                ) : (
                  <div className="w-5 h-5 rounded-full border-2 border-slate-300 flex items-center justify-center">
                    <span className="text-[10px] font-bold text-slate-400">{idx + 1}</span>
                  </div>
                )}
              </div>
              {/* Texto */}
              <div>
                <p className={`text-sm font-medium leading-tight ${step.done ? "line-through text-slate-400" : "text-slate-800"}`}>
                  {step.title}
                </p>
                {!step.done && (
                  <p className="text-xs text-slate-500 mt-0.5 leading-snug">{step.description}</p>
                )}
              </div>
            </Link>
          ))}

          {allDone && (
            <div className="px-4 py-3 text-center">
              <p className="text-xs text-slate-500 mb-2">Você completou todos os passos iniciais!</p>
              <button
                onClick={dismiss}
                className="text-xs font-medium text-[#1c3572] hover:underline"
              >
                Dispensar este guia
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

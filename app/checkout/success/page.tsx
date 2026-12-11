"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Shield, Zap, ArrowRight } from "lucide-react";

export default function PaymentSuccessPage() {
  const router = useRouter();
  const [countdown, setCountdown] = useState(5);

  useEffect(() => {
    const interval = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          router.push("/");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [router]);

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
      <div className="max-w-md w-full">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-lg p-8 text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-green-100 mb-5">
            <Check className="w-8 h-8 text-green-600" />
          </div>

          <h1 className="text-2xl font-black text-slate-900 mb-2">
            Pagamento efetuado com sucesso!
          </h1>
          <p className="text-slate-500 text-sm mb-6">
            Seu plano foi atualizado e seu acesso está liberado. Bem-vindo ao LiciteAgora!
          </p>

          <div className="bg-slate-50 rounded-xl p-4 mb-6 text-left space-y-3">
            <div className="flex items-center gap-2.5 text-sm text-slate-600">
              <Shield className="w-4 h-4 text-green-500 shrink-0" />
              <span>Pagamento processado com segurança</span>
            </div>
            <div className="flex items-center gap-2.5 text-sm text-slate-600">
              <Zap className="w-4 h-4 text-blue-500 shrink-0" />
              <span>Acesso imediato a todos os recursos</span>
            </div>
          </div>

          <button
            onClick={() => router.push("/")}
            className="w-full py-3 rounded-xl text-sm font-bold bg-slate-900 text-white hover:bg-slate-800 transition flex items-center justify-center gap-2"
          >
            Ir para o painel
            <ArrowRight className="w-4 h-4" />
          </button>

          <p className="text-xs text-slate-400 mt-4">
            Redirecionando automaticamente em {countdown}s…
          </p>
        </div>
      </div>
    </div>
  );
}

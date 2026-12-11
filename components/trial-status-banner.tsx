"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { differenceInDays, format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Clock, Users, FileText, Sparkles, ArrowRight } from "lucide-react";

interface OrgData {
  name: string;
  plan: string;
  status: string;
  trialEndsAt: string | null;
  maxBids: number;
  maxUsers: number;
}

export function TrialStatusBanner() {
  const [org, setOrg] = useState<OrgData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((data) => {
        setOrg(data.organization || null);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  if (loading || !org) return null;

  // Só mostra se está em trial ou tem limite relevante
  const isTrial = org.status === "TRIAL";
  const diasRestantes = org.trialEndsAt
    ? differenceInDays(parseISO(org.trialEndsAt), new Date())
    : null;

  // Se não é trial e não tem limites visíveis, não mostra
  if (!isTrial && org.maxBids > 100) return null;

  const trialAcabando = diasRestantes !== null && diasRestantes <= 3 && diasRestantes > 0;
  const trialVencido = diasRestantes !== null && diasRestantes <= 0;

  return (
    <div
      className="rounded-xl border px-5 py-4 mb-4"
      style={{
        background: trialVencido
          ? "linear-gradient(135deg, #fef2f2 0%, #fee2e2 100%)"
          : trialAcabando
          ? "linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)"
          : "linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%)",
        borderColor: trialVencido ? "#fca5a5" : trialAcabando ? "#fcd34d" : "#86efac",
      }}
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
            style={{
              background: trialVencido ? "#dc2626" : trialAcabando ? "#d97706" : "#16a34a",
            }}
          >
            {trialVencido ? (
              <Clock className="w-5 h-5 text-white" />
            ) : (
              <Sparkles className="w-5 h-5 text-white" />
            )}
          </div>
          <div>
            <p
              className="font-semibold text-sm"
              style={{
                color: trialVencido ? "#991b1b" : trialAcabando ? "#92400e" : "#166534",
              }}
            >
              {trialVencido
                ? "Seus 7 dias acabaram"
                : isTrial
                ? `Experimente: ${diasRestantes} dia${diasRestantes === 1 ? "" : "s"} restante${diasRestantes === 1 ? "" : "s"}`
                : `Plano ${org.plan}`}
            </p>
            <p className="text-xs mt-0.5" style={{ color: "#64748b" }}>
              <span className="inline-flex items-center gap-1 mr-3">
                <FileText className="w-3 h-3" />
                {org.maxBids === 0 ? "Licitações ilimitadas" : `Até ${org.maxBids} licitações`}
              </span>
              <span className="inline-flex items-center gap-1">
                <Users className="w-3 h-3" />
                Até {org.maxUsers} usuário{org.maxUsers === 1 ? "" : "s"}
              </span>
              {org.trialEndsAt && isTrial && (
                <span className="ml-3">
                  (até {format(parseISO(org.trialEndsAt), "dd/MM", { locale: ptBR })})
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {isTrial && !trialVencido && (
            <p className="text-xs hidden lg:block" style={{ color: "#64748b" }}>
              Após o teste: <strong className="text-slate-700">R$ 197/mês</strong> ou{" "}
              <strong className="text-slate-700">R$ 1.884/ano</strong>
            </p>
          )}
          <Link href="/config/plan">
            <Button
              size="sm"
              style={{
                background: trialVencido ? "#dc2626" : trialAcabando ? "#d97706" : "#16a34a",
                color: "#fff",
              }}
            >
              {trialVencido
                ? "Ativar agora"
                : trialAcabando
                ? "Garantir desconto"
                : "Ver planos"}
              <ArrowRight className="w-4 h-4 ml-1" />
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}

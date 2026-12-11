"use client";

import { useState } from "react";
import { trackHomologationSignupClick } from "@/lib/funnel-tracking";
import { Bell, Loader2 } from "lucide-react";

// Persiste evento no banco via API pública
function trackSignupClickPersisted(data: {
  orgao?: string;
  uf?: string;
  cnpjFornecedor?: string;
  source?: string;
  campaign?: string;
}) {
  if (typeof window !== "undefined") {
    fetch("/api/funnel/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "homologation:signup_click",
        stage: "acquisition",
        source: data.source,
        data: {
          orgao: data.orgao,
          uf: data.uf,
          cnpjFornecedor: data.cnpjFornecedor,
          campaign: data.campaign,
        },
      }),
    }).catch(() => {});
  }
}

interface Props {
  baseUrl?: string;
  orgao?: string;
  uf?: string;
  cnpjOrgao?: string;
  cnpjFornecedor?: string;
  valor?: number;
  pncp?: string;
  compraKey?: string;
  vigenciaFim?: string | null;
  objeto?: string | null;
  nomeForn?: string | null;
  emailForn?: string | null;
  telForn?: string | null;
  cnaeForn?: string | null;
  utmSource?: string;
  utmCampaign?: string;
  children: React.ReactNode;
}

/**
 * Link de signup que gera um token opaco para evitar exposição de dados na URL.
 * Mantém apenas UTM na query string para analytics.
 */
export function SignupLink({
  baseUrl,
  orgao,
  uf,
  cnpjOrgao,
  cnpjFornecedor,
  valor,
  pncp,
  compraKey,
  vigenciaFim,
  objeto,
  nomeForn,
  emailForn,
  telForn,
  cnaeForn,
  utmSource = "homologacao",
  utmCampaign = "alerta_orgao",
  children,
}: Props) {
  const [loading, setLoading] = useState(false);

  const resolveBaseUrl = () => {
    if (baseUrl) return baseUrl;
    if (typeof window !== "undefined") return window.location.origin;
    return "https://www.liciteagora.com.br";
  };

  const handleClick = async () => {
    trackHomologationSignupClick({
      orgao,
      uf,
      cnpjOrgao,
      cnpjFornecedor,
      valor,
      pncp,
      compraKey,
      source: utmSource,
      campaign: utmCampaign,
    });
    // Persiste no banco via API
    trackSignupClickPersisted({
      orgao,
      uf,
      cnpjFornecedor,
      source: utmSource,
      campaign: utmCampaign,
    });

    setLoading(true);
    try {
      const res = await fetch("/api/auth/signup-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgao,
          uf,
          pncp,
          valor,
          vigenciaFim,
          cnpjForn: cnpjFornecedor,
          objeto,
          compraKey,
          nomeForn,
          emailForn,
          telForn,
          cnaeForn,
          utm_source: utmSource,
          utm_campaign: utmCampaign,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        // Fallback: redireciona para signup sem dados pré-preenchidos
        const fallbackBase = resolveBaseUrl();
        window.location.href = `${fallbackBase}/signup?utm_source=${encodeURIComponent(utmSource)}&utm_campaign=${encodeURIComponent(utmCampaign)}`;
        return;
      }

      // Vai direto para /convite (passwordless) — evita o hop extra por /signup,
      // que só serve para quem não tem token.
      const url = new URL("/convite", resolveBaseUrl());
      url.searchParams.set("t", data.token);
      url.searchParams.set("utm_source", utmSource);
      url.searchParams.set("utm_campaign", utmCampaign);
      window.location.href = url.toString();
    } catch {
      window.location.href = `${resolveBaseUrl()}/signup?utm_source=${encodeURIComponent(utmSource)}&utm_campaign=${encodeURIComponent(utmCampaign)}`;
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      onClick={handleClick}
      disabled={loading}
      className="inline-flex items-center gap-2 bg-[#f07a0a] hover:bg-[#d96a00] disabled:opacity-60 text-white font-medium px-6 py-2.5 rounded-lg transition-colors text-sm mt-2"
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bell className="w-4 h-4" />}
      {children}
    </button>
  );
}

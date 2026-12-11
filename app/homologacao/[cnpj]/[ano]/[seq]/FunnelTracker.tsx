"use client";

import { useEffect } from "react";
import { trackHomologationView } from "@/lib/funnel-tracking";

interface Props {
  orgao?: string;
  uf?: string;
  cnpjOrgao?: string;
  cnpjFornecedor?: string;
  valor?: number;
  pncp?: string;
  compraKey?: string;
  diasRestantes?: number | null;
}

// Persiste evento no banco via API pública — trackHomologationView() sozinho
// só loga (captureEvent -> logger.info), não grava no FunnelEvent. Sem isso,
// homologation:view fica sempre zerado mesmo com tráfego real na página.
function trackHomologationViewPersisted(data: {
  orgao?: string;
  uf?: string;
  cnpjOrgao?: string;
  cnpjFornecedor?: string;
  valor?: number;
  pncp?: string;
  compraKey?: string;
  diasRestantes?: number;
  source?: string;
  campaign?: string;
}) {
  if (typeof window === "undefined") return;
  fetch("/api/funnel/track", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event: "homologation:view",
      stage: "acquisition",
      source: data.source,
      data: {
        orgao: data.orgao,
        uf: data.uf,
        cnpjOrgao: data.cnpjOrgao,
        cnpjFornecedor: data.cnpjFornecedor,
        valor: data.valor,
        pncp: data.pncp,
        compraKey: data.compraKey,
        diasRestantes: data.diasRestantes,
        campaign: data.campaign,
      },
    }),
  }).catch(() => {});
}

/**
 * Componente cliente que tracka visualização da página de homologação
 */
export function FunnelTracker({
  orgao,
  uf,
  cnpjOrgao,
  cnpjFornecedor,
  valor,
  pncp,
  compraKey,
  diasRestantes,
}: Props) {
  useEffect(() => {
    const source = typeof window !== "undefined" ? new URL(window.location.href).searchParams.get("utm_source") || "direct" : "direct";
    const campaign = typeof window !== "undefined" ? new URL(window.location.href).searchParams.get("utm_campaign") || undefined : undefined;

    trackHomologationView({
      orgao,
      uf,
      cnpjOrgao,
      cnpjFornecedor,
      valor,
      pncp,
      compraKey,
      diasRestantes: diasRestantes ?? undefined,
      source,
      campaign,
    });

    trackHomologationViewPersisted({
      orgao,
      uf,
      cnpjOrgao,
      cnpjFornecedor,
      valor,
      pncp,
      compraKey,
      diasRestantes: diasRestantes ?? undefined,
      source,
      campaign,
    });
  }, [orgao, uf, cnpjOrgao, cnpjFornecedor, valor, pncp, compraKey, diasRestantes]);

  return null; // Não renderiza nada
}

"use client";

import { useEffect, useRef } from "react";
import { trackActivity } from "@/lib/funnel-tracking";

/**
 * Dispara um evento de telemetria de produto (usuário autenticado) ao montar.
 * Usado em server components que precisam registrar eventos de visualização
 * (app:bid_view, paywall:viewed, checkout:viewed...). Falha silenciosa por
 * design — tracking nunca quebra a página.
 */
export function TrackEvent({
  event,
  data,
}: {
  event: "app:page_view" | "app:search" | "app:bid_view" | "app:feature_used" | "checkout:viewed" | "paywall:viewed";
  data?: Record<string, unknown>;
}) {
  const firedRef = useRef(false);

  useEffect(() => {
    if (firedRef.current) return;
    firedRef.current = true;
    trackActivity(event, data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}

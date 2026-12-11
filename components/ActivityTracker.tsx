"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useUser } from "@/lib/user-context";
import { trackActivity } from "@/lib/funnel-tracking";

/**
 * Registra app:page_view a cada navegação de usuário autenticado —
 * alimenta a jornada individual em /admin/funnel?email=X com
 * "quais telas ele visitou" (path + query string incluem filtros/busca).
 * Superadmin é pulado: navegação do operador não é sinal de produto.
 */
export function ActivityTracker() {
  const { user, loaded } = useUser();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lastPath = useRef<string | null>(null);

  // Identifica a sessão no Clarity — replay passa a aparecer com
  // email/empresa no dashboard em vez de "sessão anônima". O bootstrap
  // do Clarity enfileira chamadas, então pode rodar antes do tag carregar.
  useEffect(() => {
    if (!loaded || !user || user.isSuperAdmin) return;
    try {
      const cl = (window as any).clarity;
      if (typeof cl === "function") {
        cl("identify", user.email, undefined, undefined, user.organization?.name ?? undefined);
        cl("set", "org",    user.organization?.name ?? "");
        cl("set", "plan",   user.organization?.plan ?? "");
        cl("set", "status", user.organization?.status ?? "");
        cl("set", "role",   user.role);
      }
    } catch {}
  }, [loaded, user]);

  useEffect(() => {
    if (!loaded || !user || user.isSuperAdmin) return;
    const path = `${pathname}${searchParams.toString() ? `?${searchParams}` : ""}`;
    if (path === lastPath.current) return;
    lastPath.current = path;
    trackActivity("app:page_view", { path });
  }, [loaded, user, pathname, searchParams]);

  return null;
}

// WhatsApp comercial — canal humano de dúvidas (não broadcast).
// O número vem do cadastro no superadmin (AppSettings key
// "whatsapp_comercial"), exposto via GET /api/whatsapp com cache.
// Fallback: NEXT_PUBLIC_WHATSAPP_NUMBER (somente dígitos, ex: 5569999999999).
// Texto pré-preenchido carrega contexto do lead.

"use client";

import { useEffect, useState } from "react";

const ENV_NUMBER = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER ?? "";

let cached: string | null | undefined; // undefined = ainda não buscou

export function waLink(number: string | null | undefined, message: string): string | null {
  const n = (number || ENV_NUMBER || "").replace(/\D/g, "");
  if (!n) return null;
  return `https://wa.me/${n}?text=${encodeURIComponent(message)}`;
}

export function waMessage(ctx: { empresa?: string | null; orgao?: string | null; origem: string }): string {
  const parts = [`Olá! Vim pelo LiciteAgora (${ctx.origem})`];
  if (ctx.empresa) parts.push(`Empresa: ${ctx.empresa}`);
  if (ctx.orgao) parts.push(`Contrato/órgão: ${ctx.orgao}`);
  parts.push("Tenho uma dúvida sobre a plataforma.");
  return parts.join("\n");
}

// Retorna o href wa.me pronto, ou null enquanto carrega / se não há
// número configurado (botão deve ficar oculto nesse caso).
export function useWaLink(message: string): string | null {
  const [number, setNumber] = useState<string | null>(cached ?? ENV_NUMBER ?? null);

  useEffect(() => {
    if (cached !== undefined) return;
    let alive = true;
    fetch("/api/whatsapp")
      .then((r) => r.json())
      .then((d) => {
        cached = typeof d?.number === "string" && d.number ? d.number : null;
        if (alive && cached) setNumber(cached);
      })
      .catch(() => {
        cached = null;
      });
    return () => {
      alive = false;
    };
  }, []);

  return waLink(number, message);
}

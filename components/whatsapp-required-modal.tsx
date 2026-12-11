"use client";

import React, { useState } from "react";
import { useUser } from "@/lib/user-context";

function formatWhatsapp(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 2) return digits.length ? `(${digits}` : "";
  if (digits.length <= 7) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

/**
 * Janela bloqueante de atualização cadastral: exige celular (WhatsApp)
 * de todo usuário logado que ainda não informou o número.
 * Sem opção de fechar — só sai preenchendo.
 */
export function WhatsappRequiredModal() {
  const { user, loaded, refresh } = useUser();
  const [whatsapp, setWhatsapp] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!loaded || !user || user.whatsappNumber) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const digits = whatsapp.replace(/\D/g, "");
    if (digits.length !== 11 || digits[2] !== "9") {
      setError(
        digits.length === 10
          ? "Esse número parece fixo — informe um celular com WhatsApp (ex.: (34) 99999-0000)"
          : "Informe o celular com DDD (ex.: (34) 99999-0000)"
      );
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/settings/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ whatsappNumber: digits }),
      });
      if (!res.ok) {
        setError("Não foi possível salvar. Tente novamente.");
        return;
      }
      refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div
        className="w-full max-w-md rounded-2xl p-8"
        style={{ background: "#12161f", border: "1px solid rgba(255,255,255,.1)", boxShadow: "0 24px 64px rgba(0,0,0,.5)" }}
      >
        <h2 className="text-xl font-bold text-white">Atualização cadastral</h2>
        <p className="mt-2 text-[14px] leading-relaxed text-[#8b95a9]">
          Para continuar usando a plataforma, atualize o cadastro da empresa
          {user.organization?.name ? ` (${user.organization.name})` : ""} com o número de celular.
        </p>

        <form onSubmit={handleSave} className="mt-6 space-y-4">
          <div>
            <label htmlFor="wa-required" className="mb-1.5 block text-[13px] font-medium text-[#c6cddb]">
              Celular com WhatsApp <span className="text-[#f07a0a]">*</span>
            </label>
            <input
              id="wa-required"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required
              autoFocus
              placeholder="(34) 99999-0000"
              value={whatsapp}
              onChange={(e) => setWhatsapp(formatWhatsapp(e.target.value))}
              className="h-11 w-full rounded-lg border border-white/10 bg-white/5 px-3 text-[15px] text-white placeholder:text-[#525b70] focus:border-[#f07a0a] focus:outline-none focus:ring-1 focus:ring-[#f07a0a]"
            />
          </div>

          {error && <p className="text-[13px] text-[#ff8a80]">{error}</p>}

          <button
            type="submit"
            disabled={saving}
            className="h-11 w-full rounded-lg font-semibold text-[15px] text-white transition-opacity disabled:opacity-60"
            style={{ background: "#f07a0a" }}
          >
            {saving ? "Salvando..." : "Salvar e continuar"}
          </button>
        </form>
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2, CheckCircle2 } from "lucide-react";

export function ImportarBtn({ compraKey, orgaoNome }: { compraKey: string; orgaoNome: string }) {
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const router = useRouter();

  async function handleImport() {
    setLoading(true);
    try {
      const res = await fetch("/api/licitantes/prospeccao-pncp/importar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ compraKey }),
      });

      if (res.status === 401 || res.status === 403) {
        // Não logado → fluxo tokenizado via /convite (mesmo funil dos outros CTAs),
        // em vez de jogar o visitante frio numa tela de login
        try {
          const tk = await fetch("/api/auth/signup-token", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              orgao: orgaoNome,
              compraKey,
              utm_source: "homologacao",
              utm_campaign: "importar_contrato",
            }),
          });
          const data = await tk.json().catch(() => ({}));
          if (tk.ok && data.token) {
            router.push(`/convite?t=${data.token}&utm_source=homologacao&utm_campaign=importar_contrato`);
            return;
          }
        } catch { /* cai no fallback abaixo */ }
        router.push("/signup?utm_source=homologacao&utm_campaign=importar_contrato");
        return;
      }

      const data = await res.json();
      if (data.alreadyExists) {
        router.push(`/bids/${data.bidId}`);
      } else if (data.bidId) {
        setDone(true);
        setTimeout(() => router.push(`/bids/${data.bidId}`), 800);
      }
    } catch {
      alert("Erro ao importar. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <button className="bg-[#38d9a9] text-[#011d3a] font-bold px-6 py-3 rounded-xl text-sm flex items-center justify-center gap-2 cursor-default">
        <CheckCircle2 className="w-4 h-4" />
        Importado! Redirecionando...
      </button>
    );
  }

  return (
    <button
      onClick={handleImport}
      disabled={loading}
      className="bg-white hover:bg-white/90 text-[#02264b] font-bold px-6 py-3 rounded-xl transition-colors text-sm flex items-center justify-center gap-2 border border-white/20 disabled:opacity-70"
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
      {loading ? "Importando..." : `Importar contrato de ${orgaoNome}`}
    </button>
  );
}

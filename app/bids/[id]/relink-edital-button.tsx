"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Loader2, Link2 } from "lucide-react";

export function RelinkEditalButton({ licitacaoId }: { licitacaoId: string }) {
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function handle() {
    setLoading(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/bids/${licitacaoId}/relink-edital`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setMsg({ ok: false, text: data.error ?? "Erro ao re-vincular" });
      } else {
        setMsg({ ok: true, text: data.msg ?? "Vinculado com sucesso!" });
        // Recarrega a página para mostrar os dados
        setTimeout(() => window.location.reload(), 1500);
      }
    } catch {
      setMsg({ ok: false, text: "Erro de conexão" });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-2">
      <Button size="sm" variant="outline" onClick={handle} disabled={loading} className="border-amber-300 text-amber-700 hover:bg-amber-50">
        {loading ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Link2 className="w-3.5 h-3.5 mr-1" />}
        Re-vincular Edital
      </Button>
      {msg && (
        <p className={`text-xs ${msg.ok ? "text-green-700" : "text-red-600"}`}>{msg.text}</p>
      )}
    </div>
  );
}

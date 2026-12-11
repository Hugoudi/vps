"use client";

import { useEffect, useState } from "react";
import { TrendingUp, TrendingDown, Minus, X, BarChart2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

// ─── Tipos ────────────────────────────────────────────────────────────────────

interface PriceRecord {
  ataNumero:       string;
  dataInicio:      string;
  orgao:           string;
  descricao:       string;
  valorUnitario:   number;
  marca:           string | null;
  modelo:          string | null;
  precoReferencia: number | null;
}

interface PriceHistoryResult {
  query:         string;
  count:         number;
  min:           number | null;
  max:           number | null;
  avg:           number | null;
  referenceAvg:  number | null;
  items:         PriceRecord[];
}

interface Props {
  descricao:   string;
  onClose:     () => void;
  /** Se informado, colore o valor atual vs. histórico */
  valorAtual?: number | null;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmt(v: number | null | undefined) {
  if (v == null) return "—";
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function fmtDate(s: string) {
  return new Date(s).toLocaleDateString("pt-BR", { month: "short", year: "numeric" });
}

function barWidth(value: number, min: number, max: number): number {
  if (max === min) return 60;
  return Math.round(20 + ((value - min) / (max - min)) * 70);
}

// ─── Componente ──────────────────────────────────────────────────────────────

export function PriceIntelligencePanel({ descricao, onClose, valorAtual }: Props) {
  const [data,    setData]    = useState<PriceHistoryResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState("");

  useEffect(() => {
    setLoading(true);
    setError("");
    // Extrai os primeiros 40 chars relevantes como query
    const q = descricao.replace(/[^\w\s]/g, " ").trim().split(/\s+/).slice(0, 5).join(" ");
    fetch(`/api/price-history?q=${encodeURIComponent(q)}`)
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "Erro");
        setData(json);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [descricao]);

  // Avalia se o valor atual está acima/abaixo da média
  const posicao = (() => {
    if (!data?.avg || !valorAtual) return null;
    const pct = ((valorAtual - data.avg) / data.avg) * 100;
    if (pct < -5)  return { label: `${Math.abs(pct).toFixed(0)}% abaixo da média`, color: "text-green-600", Icon: TrendingDown };
    if (pct > 5)   return { label: `${pct.toFixed(0)}% acima da média`, color: "text-red-500", Icon: TrendingUp };
    return { label: "Na média histórica", color: "text-blue-600", Icon: Minus };
  })();

  return (
    <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 space-y-3 text-sm shadow-sm">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-blue-700 font-semibold">
          <BarChart2 className="w-4 h-4" />
          Inteligência de Preço
        </div>
        <button onClick={onClose} className="text-blue-400 hover:text-blue-700 rounded p-0.5">
          <X className="w-4 h-4" />
        </button>
      </div>

      <p className="text-xs text-blue-500 line-clamp-2">
        Buscando por: <em>{descricao.slice(0, 80)}</em>
      </p>

      {/* Conteúdo */}
      {loading && (
        <div className="flex items-center gap-2 py-4 justify-center text-blue-400">
          <Loader2 className="w-4 h-4 animate-spin" /> Buscando histórico...
        </div>
      )}

      {error && (
        <p className="text-xs text-red-500">Erro ao buscar: {error}</p>
      )}

      {!loading && !error && data?.count === 0 && (
        <div className="py-3 text-center text-blue-400 text-xs">
          Nenhum registro histórico encontrado para este item.<br />
          Os dados aparecem após ATAs serem geradas no sistema.
        </div>
      )}

      {!loading && !error && data && data.count > 0 && (
        <>
          {/* Cards de estatística */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: "Menor preço ganho", value: data.min, color: "bg-green-100 text-green-800 border-green-200" },
              { label: "Média histórica",   value: data.avg, color: "bg-blue-100 text-blue-800 border-blue-200" },
              { label: "Maior preço ganho", value: data.max, color: "bg-orange-100 text-orange-800 border-orange-200" },
            ].map(({ label, value, color }) => (
              <div key={label} className={`rounded-md border px-3 py-2 text-center ${color}`}>
                <p className="text-[10px] font-medium opacity-70">{label}</p>
                <p className="font-bold text-base leading-tight">{fmt(value)}</p>
              </div>
            ))}
          </div>

          {/* Preço referência do edital */}
          {data.referenceAvg != null && (
            <div className="text-xs text-gray-500">
              Preço de referência médio dos editais: <strong className="text-gray-700">{fmt(data.referenceAvg)}</strong>
            </div>
          )}

          {/* Posição do valor atual */}
          {posicao && valorAtual && (
            <div className={`flex items-center gap-1.5 text-xs font-medium ${posicao.color}`}>
              <posicao.Icon className="w-3.5 h-3.5" />
              Seu valor atual ({fmt(valorAtual)}) está {posicao.label}
            </div>
          )}

          {/* Últimos registros */}
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            <p className="text-[10px] text-gray-400 uppercase tracking-wide font-semibold">
              Últimas ATAs ({data.count} registros)
            </p>
            {data.items.slice(0, 10).map((rec, i) => (
              <div key={i} className="flex items-center gap-2 bg-white rounded border border-gray-100 px-2 py-1">
                {/* Barra proporcional */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1 mb-0.5">
                    <span className="text-[10px] text-gray-500 truncate">
                      {fmtDate(rec.dataInicio)} · {rec.orgao.slice(0, 30)}
                    </span>
                    <span className="text-xs font-semibold text-gray-800 shrink-0">{fmt(rec.valorUnitario)}</span>
                  </div>
                  <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-400 rounded-full"
                      style={{ width: `${barWidth(rec.valorUnitario, data.min!, data.max!)}%` }}
                    />
                  </div>
                  {(rec.marca || rec.modelo) && (
                    <p className="text-[9px] text-gray-400 mt-0.5">{[rec.marca, rec.modelo].filter(Boolean).join(" · ")}</p>
                  )}
                </div>
              </div>
            ))}
          </div>

          <p className="text-[10px] text-gray-400 text-right">
            Baseado em {data.count} ATA{data.count !== 1 ? "s" : ""} registradas nesta organização
          </p>
        </>
      )}
    </div>
  );
}

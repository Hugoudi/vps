"use client";

import { useEffect, useState } from "react";
import {
  Building2,
  Minus,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Info,
  RefreshCw,
  ExternalLink,
} from "lucide-react";
import type { OrgaoRisco, OrgaoSaudeResult } from "@/types/orgao-saude";

// ── Helpers de formatação ──────────────────────────────────────────────────────

function fmtCnpj(cnpj: string): string {
  const d = cnpj.replace(/\D/g, "");
  if (d.length !== 14) return cnpj;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("pt-BR");
  } catch {
    return iso;
  }
}

// ── Configuração visual por nível de risco ────────────────────────────────────

const RISCO_CONFIG: Record<
  OrgaoRisco,
  { label: string; badgeBg: string; badgeText: string; ring: string; dot: string }
> = {
  baixo: {
    label: "Risco Baixo",
    badgeBg: "bg-emerald-50 border-emerald-200",
    badgeText: "text-emerald-700",
    ring: "ring-emerald-200",
    dot: "bg-emerald-500",
  },
  moderado: {
    label: "Risco Moderado",
    badgeBg: "bg-amber-50 border-amber-200",
    badgeText: "text-amber-700",
    ring: "ring-amber-200",
    dot: "bg-amber-500",
  },
  alto: {
    label: "Risco Alto",
    badgeBg: "bg-orange-50 border-orange-200",
    badgeText: "text-orange-700",
    ring: "ring-orange-200",
    dot: "bg-orange-500",
  },
  critico: {
    label: "Risco Crítico",
    badgeBg: "bg-red-50 border-red-200",
    badgeText: "text-red-700",
    ring: "ring-red-200",
    dot: "bg-red-500",
  },
  sem_dados: {
    label: "Sem Dados",
    badgeBg: "bg-slate-100 border-slate-200",
    badgeText: "text-slate-500",
    ring: "ring-slate-200",
    dot: "bg-slate-400",
  },
};

// ── Barra de progresso colorida ───────────────────────────────────────────────

function ScoreBar({
  value,
  label,
  subtitle,
}: {
  value: number | null;
  label: string;
  subtitle?: string;
}) {
  if (value === null) return null;
  const pct = Math.max(0, Math.min(100, value));
  const color =
    pct >= 70 ? "bg-emerald-500" : pct >= 45 ? "bg-amber-500" : "bg-red-500";

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-600 font-medium">{label}</span>
        <span className="font-semibold text-slate-700 tabular-nums">{pct}</span>
      </div>
      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {subtitle && <p className="text-[10px] text-slate-400 leading-tight">{subtitle}</p>}
    </div>
  );
}

// ── Estado do status do CNPJ ──────────────────────────────────────────────────

function CnpjStatusBadge({
  status,
}: {
  status: OrgaoSaudeResult["cnpjStatus"];
}) {
  const cfg: Record<
    string,
    { label: string; icon: React.ReactNode; cls: string }
  > = {
    ativa: {
      label: "Ativa",
      icon: <CheckCircle2 className="w-3.5 h-3.5" />,
      cls: "text-emerald-600 bg-emerald-50",
    },
    baixada: {
      label: "Baixada",
      icon: <XCircle className="w-3.5 h-3.5" />,
      cls: "text-red-600 bg-red-50",
    },
    suspensa: {
      label: "Suspensa",
      icon: <AlertTriangle className="w-3.5 h-3.5" />,
      cls: "text-orange-600 bg-orange-50",
    },
    inapta: {
      label: "Inapta",
      icon: <AlertTriangle className="w-3.5 h-3.5" />,
      cls: "text-red-600 bg-red-50",
    },
    desconhecido: {
      label: "Desconhecido",
      icon: <Minus className="w-3.5 h-3.5" />,
      cls: "text-slate-500 bg-slate-100",
    },
  };
  const c = cfg[status] ?? cfg.desconhecido;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${c.cls}`}
    >
      {c.icon}
      {c.label}
    </span>
  );
}

// ── Skeleton de loading ───────────────────────────────────────────────────────

function Skeleton() {
  return (
    <div className="animate-pulse space-y-3 p-4">
      <div className="flex items-center gap-3">
        <div className="h-8 w-8 rounded-lg bg-slate-200" />
        <div className="flex-1 space-y-2">
          <div className="h-4 w-48 rounded bg-slate-200" />
          <div className="h-3 w-32 rounded bg-slate-100" />
        </div>
        <div className="h-6 w-28 rounded-full bg-slate-200" />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <div className="h-3 w-24 rounded bg-slate-100" />
          <div className="h-3 w-36 rounded bg-slate-100" />
          <div className="h-3 w-28 rounded bg-slate-100" />
        </div>
        <div className="space-y-2">
          <div className="h-2 rounded-full bg-slate-100" />
          <div className="h-2 rounded-full bg-slate-100" />
          <div className="h-2 rounded-full bg-slate-100" />
        </div>
      </div>
    </div>
  );
}

// ── Card principal ─────────────────────────────────────────────────────────────

interface OrgaoSaudeCardProps {
  cnpj?: string | null;
  orgaoNome?: string;
}

export function OrgaoSaudeCard({ cnpj, orgaoNome }: OrgaoSaudeCardProps) {
  const [data, setData] = useState<OrgaoSaudeResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cnpjLimpo = cnpj?.replace(/\D/g, "") ?? "";

  useEffect(() => {
    if (!cnpjLimpo || cnpjLimpo.length !== 14) return;
    setLoading(true);
    setError(null);
    fetch(`/api/orgao/saude?cnpj=${cnpjLimpo}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => setData(d))
      .catch((e) => setError(String(e?.message ?? "Erro ao consultar saúde do órgão")))
      .finally(() => setLoading(false));
  }, [cnpjLimpo]);

  // ── Sem CNPJ identificado ─────────────────────────────────────────────────

  if (!cnpjLimpo || cnpjLimpo.length !== 14) {
    return (
      <div className="flex flex-col items-center justify-center py-10 text-center space-y-2 text-slate-400">
        <Building2 className="w-10 h-10 text-slate-300" />
        <p className="text-sm font-medium">CNPJ do órgão não identificado no edital</p>
        <p className="text-xs max-w-xs">
          O sistema não localizou o CNPJ do órgão licitante neste documento. O painel
          de saúde financeira estará disponível quando o CNPJ for detectado.
        </p>
      </div>
    );
  }

  if (loading) return <Skeleton />;

  if (error) {
    return (
      <div className="flex items-center gap-3 p-4 bg-red-50 rounded-lg border border-red-200 text-sm text-red-700">
        <AlertTriangle className="w-4 h-4 flex-shrink-0" />
        <span>{error}</span>
      </div>
    );
  }

  if (!data) return null;

  const risco = RISCO_CONFIG[data.risco];
  const capag = data.capag;

  return (
    <div className="space-y-3">

      {/* ── Header ─────────────────────────────────────────────────── */}
      <div className={`flex items-start gap-3 p-3.5 rounded-xl border ${risco.ring} ring-1 bg-white`}>
        <div className="flex-shrink-0 w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center">
          <Building2 className="w-5 h-5 text-slate-500" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-slate-800 text-sm leading-snug truncate">
            {data.nomeOrgao || orgaoNome || "Órgão Público"}
          </p>
          <p className="text-xs text-slate-400 mt-0.5">
            CNPJ: {fmtCnpj(data.cnpj)} · {data.naturezaJuridica}
          </p>
        </div>
        <span
          className={`flex-shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${risco.badgeBg} ${risco.badgeText}`}
        >
          <span className={`w-2 h-2 rounded-full ${risco.dot}`} />
          {risco.label}
        </span>
      </div>

      {/* ── Situação Cadastral ──────────────────────────────────────── */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          Situação Cadastral
        </p>
        <div className="flex items-center justify-between">
          <span className="text-xs text-slate-500">Status CNPJ</span>
          <CnpjStatusBadge status={data.cnpjStatus} />
        </div>
        {data.porte && (
          <div className="flex items-center justify-between border-t border-slate-100 pt-2">
            <span className="text-xs text-slate-500">Porte</span>
            <span className="text-xs font-medium text-slate-700">{data.porte}</span>
          </div>
        )}
        {data.dataAbertura && (
          <div className="flex items-center justify-between border-t border-slate-100 pt-2">
            <span className="text-xs text-slate-500">Início de Atividade</span>
            <span className="text-xs font-medium text-slate-700">
              {fmtDate(data.dataAbertura)}
            </span>
          </div>
        )}
        {/* Indicador cadastral */}
        <div className="border-t border-slate-100 pt-2">
          <ScoreBar
            value={data.indicadores.cadastral}
            label="Score Cadastral"
            subtitle="Baseado na regularidade do CNPJ"
          />
        </div>
      </div>

      {/* ── CAPAG — Capacidade de Pagamento (Tesouro Transparente) ── */}
      {capag && (
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                CAPAG — Capacidade de Pagamento
              </p>
              <p className="text-[10px] text-slate-400">
                {capag.exercicio ? `Exercício ${capag.exercicio}` : ""}
              </p>
            </div>
            {capag.disponivel && capag.classificacao ? (
              <div className="flex flex-col items-center gap-0.5">
                <span className={`text-xl font-bold px-3 py-1 rounded-lg border ${
                  capag.classificacao === "A" ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
                  capag.classificacao === "B" ? "bg-blue-50 text-blue-700 border-blue-200" :
                  capag.classificacao === "C" ? "bg-amber-50 text-amber-700 border-amber-200" :
                  "bg-red-50 text-red-700 border-red-200"
                }`}>
                  {capag.classificacao}
                </span>
                <span className={`text-[9px] font-medium ${
                  capag.classificacao === "A" ? "text-emerald-600" :
                  capag.classificacao === "B" ? "text-blue-600" :
                  capag.classificacao === "C" ? "text-amber-600" : "text-red-600"
                }`}>
                  {capag.classificacao === "A" ? "Boa capacidade" :
                   capag.classificacao === "B" ? "Capacidade regular" :
                   capag.classificacao === "C" ? "Capacidade limitada" : "Sem capacidade"}
                </span>
              </div>
            ) : (
              <span className="text-[10px] text-slate-400 italic">Não disponível</span>
            )}
          </div>

          {/* Barra visual A → B → C → D */}
          {capag.disponivel && capag.classificacao && (
            <div className="flex items-center gap-1">
              {(["A", "B", "C", "D"] as const).map((nota) => (
                <div key={nota} className="flex-1 flex flex-col items-center gap-0.5">
                  <div className={`h-2 w-full rounded-full ${
                    nota === capag.classificacao
                      ? nota === "A" ? "bg-emerald-500" :
                        nota === "B" ? "bg-blue-500" :
                        nota === "C" ? "bg-amber-500" : "bg-red-500"
                      : "bg-slate-100"
                  }`} />
                  <span className={`text-[9px] font-medium ${nota === capag.classificacao ? "text-slate-600" : "text-slate-300"}`}>{nota}</span>
                </div>
              ))}
            </div>
          )}

          {capag.disponivel && (capag.endividamento || capag.poupancaCorrente || capag.liquidez) && (
            <div className="grid grid-cols-3 gap-2">
              {/* I1 — Endividamento */}
              <div className="flex flex-col bg-slate-50 rounded-lg py-2 px-2 gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-[9px] text-slate-500 font-semibold uppercase tracking-wide">I1 Endividamento</span>
                  <span className={`text-xs font-bold ${
                    capag.endividamento === "A" ? "text-emerald-600" :
                    capag.endividamento === "B" ? "text-blue-600" :
                    capag.endividamento === "C" ? "text-amber-600" : "text-slate-300"
                  }`}>{capag.endividamento ?? "—"}</span>
                </div>
                <span className="text-[10px] text-slate-400">DC / RCL</span>
                {capag.dcRclRatio !== null ? (
                  <>
                    <span className="text-sm font-bold text-slate-700">{(capag.dcRclRatio * 100).toFixed(1)}%</span>
                    {/* Barra proporcional: limite A<100%, B<150%, C>=150% */}
                    <div className="relative h-1.5 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className={`absolute left-0 top-0 h-full rounded-full ${
                          capag.endividamento === "A" ? "bg-emerald-400" :
                          capag.endividamento === "B" ? "bg-blue-400" : "bg-amber-400"
                        }`}
                        style={{ width: `${Math.min((capag.dcRclRatio / 2) * 100, 100)}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[7px] text-slate-300">
                      <span>0%</span><span>100%</span><span>150%+</span>
                    </div>
                  </>
                ) : (
                  <span className="text-[10px] text-slate-400 italic">sem RGF</span>
                )}
              </div>

              {/* I2 — Poupança Corrente */}
              <div className="flex flex-col bg-slate-50 rounded-lg py-2 px-2 gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-[9px] text-slate-500 font-semibold uppercase tracking-wide">I2 Poupança</span>
                  <span className={`text-xs font-bold ${
                    capag.poupancaCorrente === "A" ? "text-emerald-600" :
                    capag.poupancaCorrente === "B" ? "text-blue-600" :
                    capag.poupancaCorrente === "C" ? "text-amber-600" : "text-slate-300"
                  }`}>{capag.poupancaCorrente ?? "—"}</span>
                </div>
                <span className="text-[10px] text-slate-400">(Rec − Desp) / Rec</span>
                {capag.poupancaRatio !== null ? (
                  <>
                    <span className={`text-sm font-bold ${capag.poupancaRatio >= 0 ? "text-slate-700" : "text-red-500"}`}>
                      {capag.poupancaRatio >= 0 ? "+" : ""}{(capag.poupancaRatio * 100).toFixed(1)}%
                    </span>
                    {/* Barra: -20% a +20%, centro = 0 */}
                    <div className="relative h-1.5 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className={`absolute top-0 h-full rounded-full ${
                          capag.poupancaCorrente === "A" ? "bg-emerald-400" :
                          capag.poupancaCorrente === "B" ? "bg-blue-400" : "bg-amber-400"
                        }`}
                        style={{
                          left: capag.poupancaRatio >= 0 ? "50%" : `${Math.max(50 + (capag.poupancaRatio / 0.2) * 50, 0)}%`,
                          width: `${Math.min(Math.abs(capag.poupancaRatio) / 0.2 * 50, 50)}%`,
                        }}
                      />
                      <div className="absolute top-0 left-1/2 h-full w-px bg-slate-400 opacity-40" />
                    </div>
                    <div className="flex justify-between text-[7px] text-slate-300">
                      <span>−20%</span><span>0</span><span>+20%</span>
                    </div>
                  </>
                ) : (
                  <span className="text-[10px] text-slate-400 italic">—</span>
                )}
              </div>

              {/* I3 — Liquidez */}
              <div className="flex flex-col bg-slate-50 rounded-lg py-2 px-2 gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-[9px] text-slate-500 font-semibold uppercase tracking-wide">I3 Liquidez</span>
                  <span className={`text-xs font-bold ${
                    capag.liquidez === "A" ? "text-emerald-600" :
                    capag.liquidez === "B" ? "text-blue-600" :
                    capag.liquidez === "C" ? "text-amber-600" : "text-slate-300"
                  }`}>{capag.liquidez ?? "—"}</span>
                </div>
                <span className="text-[10px] text-slate-400">RAP / Caixa</span>
                {capag.liquidezRatio !== null ? (
                  <>
                    <span className="text-sm font-bold text-slate-700">{(capag.liquidezRatio * 100).toFixed(1)}%</span>
                    {/* Barra: limite A<=50%, B<=120%, C>120% */}
                    <div className="relative h-1.5 bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className={`absolute left-0 top-0 h-full rounded-full ${
                          capag.liquidez === "A" ? "bg-emerald-400" :
                          capag.liquidez === "B" ? "bg-blue-400" : "bg-amber-400"
                        }`}
                        style={{ width: `${Math.min((capag.liquidezRatio / 2) * 100, 100)}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[7px] text-slate-300">
                      <span>0%</span><span>50%</span><span>120%+</span>
                    </div>
                  </>
                ) : (
                  <span className="text-[10px] text-slate-400 italic">—</span>
                )}
              </div>
            </div>
          )}

          {!capag.disponivel && (
            <p className="text-[10px] text-slate-400">
              CAPAG não disponível para este órgão.
            </p>
          )}

          {capag.disponivel && capag.metodo === "rreo_apenas" && (
            <p className="text-[10px] text-amber-600 bg-amber-50 rounded px-2 py-1">
              Indicador de Endividamento (I1) não calculado — RGF não disponível. Classificação baseada em poupança + liquidez.
            </p>
          )}

          <a
            href="https://www.tesourotransparente.gov.br/temas/estados-e-municipios/capacidade-de-pagamento-capag"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-[10px] text-blue-400 hover:text-blue-600"
          >
            Ver CAPAG oficial no Tesouro Transparente
            <ExternalLink className="w-2.5 h-2.5" />
          </a>
        </div>
      )}

      {/* ── Avisos ──────────────────────────────────────────────────── */}
      {data.avisos.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 space-y-1.5">
          <div className="flex items-center gap-1.5 text-amber-700 text-xs font-semibold">
            <AlertTriangle className="w-3.5 h-3.5" />
            {data.avisos.length === 1 ? "Aviso" : `${data.avisos.length} Avisos`}
          </div>
          <ul className="space-y-1">
            {data.avisos.map((aviso, i) => (
              <li key={i} className="flex items-start gap-1.5 text-xs text-amber-700">
                <span className="flex-shrink-0 mt-0.5">·</span>
                <span>{aviso}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* ── Rodapé ────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between text-[10px] text-slate-400 px-0.5">
        <span>
          Fontes: {data.fonteDados} · Calculado em {fmtDate(data.dataCalculo)}
        </span>
        <span className="flex items-center gap-1">
          <RefreshCw className="w-2.5 h-2.5" />
          Atualiza automaticamente a cada 7 dias
        </span>
      </div>

    </div>
  );
}

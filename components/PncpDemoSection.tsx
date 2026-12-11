"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight, MapPin,
  AlertCircle, Loader2, ExternalLink, Lock, CheckCircle,
  ChevronDown, ChevronUp, RefreshCw,
} from "lucide-react";

// Mesmos tokens do sistema (duplicados — importar da page criaria ciclo)
const PANEL  = "rgba(255,255,255,0.045)";
const PANEL2 = "#011d3a";
const EDGE   = "rgba(255,255,255,0.12)";
const INK    = "#e8ecf4";
const MUTED  = "#9fb0c9";
const ACCENT = "#f07a0a";
const SIGNAL = "#38d9a9";
const MONO   = "var(--font-jetbrains-mono), monospace";

const LEAD_STOP = new Set(["para","com","por","dos","das","uma","que","aquisicao","contratacao","fornecimento","prestacao","servico","servicos","material","materiais","registro","precos"]);

// Extrai até 3 termos do objeto do edital — mesma ideia do cnpj-preview
function extrairTermosObjeto(objeto: string): string[] {
  return objeto.toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .split(/[\s,;./\-–—()\[\]]+/)
    .filter(t => t.length > 3 && !LEAD_STOP.has(t))
    .slice(0, 3);
}

// Evento de landing — email vai na raiz do body (a API lê body.email)
function trackLead(email: string, termos: string[]) {
  fetch("/api/funnel/track", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event: "landing:lead_captured", stage: "acquisition",
      source: "landing_feed", email,
      data: { termos },
    }),
  }).catch(() => {});
}

// "Avisar quando sair edital assim" — e-mail vira lead na cadência landing_recovery
function ItemLeadCapture({ objeto }: { objeto: string }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (done) {
    return <p className="text-[12px]" style={{ color: SIGNAL }}>Registrado. Saiu edital parecido, o aviso chega no seu e-mail com o prazo.</p>;
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="text-[12px] underline underline-offset-2 transition-colors hover:text-white"
        style={{ color: MUTED }}>
        Avisar quando sair edital assim
      </button>
    );
  }
  return (
    <div>
      <div className="flex gap-2 max-w-sm">
        <label htmlFor="stream-lead" className="sr-only">Seu e-mail</label>
        <input
          id="stream-lead" type="email" value={email} autoFocus
          onChange={(e) => setEmail(e.target.value)}
          placeholder="seu@empresa.com.br"
          className="flex-1 min-w-0 h-9 px-3 rounded-md text-[13px] bg-transparent outline-none focus-visible:ring-1"
          style={{ border: `1px solid ${EDGE}`, color: INK }}
        />
        <button
          type="button"
          onClick={() => {
            const clean = email.trim();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) { setErr("Informe um e-mail válido."); return; }
            setErr(null);
            const termos = extrairTermosObjeto(objeto);
            trackLead(clean, termos);
            fetch("/api/public/lead", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ email: clean, origem: "landing_feed", termos }),
            }).catch(() => {});
            setDone(true);
          }}
          className="h-9 px-4 rounded-md text-[12px] font-bold text-white transition-opacity hover:opacity-90 shrink-0"
          style={{ background: ACCENT }}
        >
          Avisar
        </button>
      </div>
      {err && <p className="text-[11px] mt-1.5" role="alert" style={{ color: "#ff9d94" }}>{err}</p>}
    </div>
  );
}

interface PncpItem {
  cnpj: string;
  orgao: string;
  uf: string;
  municipio: string | null;
  objeto: string;
  valor: string | null;
  modalidade: string;
  situacao: string | null;
  ano: number;
  seq: number;
  encerramento: string | null;
  pncpUrl: string;
  numeroControlePNCP: string | null;
}

const BLOCOS_IA = [
  { label: "Resumo Executivo", desbloqueado: true, blur: false },
  { label: "Objeto e Escopo", desbloqueado: false, blur: true },
  { label: "Requisitos de Habilitacao", desbloqueado: false, blur: true },
  { label: "Analise de Riscos", desbloqueado: false, blur: true },
  { label: "Criterio de Julgamento", desbloqueado: false, blur: true },
  { label: "Penalidades e Sancoes", desbloqueado: false, blur: true },
  { label: "Checklist de Participacao", desbloqueado: false, blur: true },
  { label: "Recomendacao Final", desbloqueado: false, blur: true },
];

function prazoLabel(encerramento: string | null): { text: string; vencido: boolean } {
  if (!encerramento) return { text: "—", vencido: false };
  const d = new Date(encerramento);
  const vencido = d < new Date();
  return {
    text: d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }),
    vencido,
  };
}

function RowSkeleton() {
  return (
    <div className="px-5 py-3.5 animate-pulse flex items-center gap-4" style={{ borderTop: `1px solid ${EDGE}` }}>
      <div className="h-3 rounded w-10" style={{ background: "rgba(255,255,255,0.1)" }} />
      <div className="h-3 rounded w-24" style={{ background: "rgba(255,255,255,0.1)" }} />
      <div className="h-3 rounded flex-1" style={{ background: "rgba(255,255,255,0.1)" }} />
      <div className="h-3 rounded w-16 hidden sm:block" style={{ background: "rgba(255,255,255,0.1)" }} />
    </div>
  );
}

function geraResumo(item: PncpItem): string {
  const local = item.municipio ? `${item.municipio}/${item.uf}` : item.uf;
  const valor = item.valor ? `Valor estimado: ${item.valor}.` : "Valor sigiloso ou não informado.";
  const prazo = item.encerramento
    ? `Prazo para envio de propostas: ${new Date(item.encerramento).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" })}.`
    : "Prazo não informado.";
  const situacao = item.situacao ? ` Situação atual: ${item.situacao}.` : "";
  return `${item.modalidade} publicado por ${item.orgao} (${local}). Objeto: ${item.objeto} ${valor} ${prazo}${situacao}`;
}

export default function PncpDemoSection() {
  const [items, setItems] = useState<PncpItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  async function fetchLatest(silent = false) {
    if (silent) setRefreshing(true); else setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/pncp-latest");
      const json = await res.json();
      if (!res.ok || !Array.isArray(json)) {
        setError(json.error ?? "Erro ao carregar licitacoes.");
      } else {
        setItems(json);
        setLastUpdated(new Date());
        if (!silent && json.length > 0) {
          const first = json[0];
          setExpanded(`${first.cnpj}-${first.ano}-${first.seq}`);
        }
      }
    } catch {
      setError("Erro de conexao com o PNCP.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    fetchLatest();
    const interval = setInterval(() => fetchLatest(true), 30_000);
    return () => clearInterval(interval);
  }, []);

  return (
    <section className="relative py-20 px-6">
      <div className="max-w-5xl mx-auto">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
          <div>
            <div className="flex items-center gap-2.5 mb-3">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75" style={{ background: SIGNAL }} />
                <span className="relative inline-flex rounded-full h-2 w-2" style={{ background: SIGNAL }} />
              </span>
              <span className="text-[12px]" style={{ color: SIGNAL, fontFamily: MONO }}>
                ao vivo
                {lastUpdated && (
                  <span style={{ color: MUTED }}>
                    {" "}· {lastUpdated.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                  </span>
                )}
              </span>
              {refreshing && <Loader2 className="w-3 h-3 animate-spin" style={{ color: MUTED }} />}
            </div>
            <h2 className="text-3xl sm:text-4xl font-medium leading-tight" style={{ color: INK }}>
              O PNCP publicando. Agora.
            </h2>
          </div>
          <p className="text-[13px] max-w-xs" style={{ color: MUTED }}>
            Edital real publicado agora no PNCP. Clique na linha e veja o que a leitura extrai.
          </p>
        </div>

        {error && !loading && (
          <div className="flex items-center gap-3 rounded-md px-4 py-3 text-[13px] mb-6" style={{ background: "rgba(179,38,30,0.12)", border: "1px solid rgba(179,38,30,0.35)", color: "#ff9d94" }}>
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span className="flex-1">{error}</span>
            <button onClick={() => fetchLatest()} className="flex items-center gap-1.5 text-xs font-semibold hover:text-white transition-colors">
              <RefreshCw className="w-3.5 h-3.5" /> Tentar novamente
            </button>
          </div>
        )}

        {/* o stream — linhas de log, não cards */}
        <div className="rounded-md overflow-hidden" style={{ border: `1px solid ${EDGE}`, background: PANEL, backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)" }}>
          {/* header do stream */}
          <div className="hidden sm:grid grid-cols-[4.5rem_9rem_1fr_7rem_5rem_2rem] gap-3 px-5 py-2.5 text-[11px]" style={{ color: MUTED, fontFamily: MONO, borderBottom: `1px solid ${EDGE}` }}>
            <span>ref</span><span>modalidade</span><span>objeto / órgão</span><span>valor</span><span>prazo</span><span />
          </div>

          {loading && [...Array(5)].map((_, i) => <RowSkeleton key={i} />)}

          {!loading && items.map((item, idx) => {
            const id = `${item.cnpj}-${item.ano}-${item.seq}`;
            const isOpen = expanded === id;
            const prazo = prazoLabel(item.encerramento);
            return (
              <div key={id} style={{ borderTop: `1px solid ${EDGE}` }}>
                <button
                  onClick={() => setExpanded(isOpen ? null : id)}
                  className="w-full text-left px-5 py-3.5 transition-colors hover:bg-white/[0.03] focus:outline-none focus-visible:bg-white/[0.05]"
                >
                  {/* linha de log */}
                  <div className="grid sm:grid-cols-[4.5rem_9rem_1fr_7rem_5rem_2rem] grid-cols-[1fr_auto] gap-x-3 gap-y-1 items-center">
                    <span className="hidden sm:block text-[11px] tabular-nums" style={{ color: MUTED, fontFamily: MONO }}>
                      {item.ano}/{String(item.seq).padStart(3, "0")}
                    </span>
                    <span className="hidden sm:block text-[11px] truncate" style={{ color: SIGNAL, fontFamily: MONO }}>
                      {item.modalidade.toLowerCase()}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium truncate" style={{ color: INK }}>{item.objeto}</span>
                      <span className="flex items-center gap-1.5 text-[11px] mt-0.5" style={{ color: MUTED }}>
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span className="truncate">{item.orgao}{item.municipio ? ` · ${item.municipio}` : ""} {item.uf}</span>
                      </span>
                    </span>
                    <span className="hidden sm:block text-[12px] font-medium tabular-nums text-right" style={{ color: item.valor ? INK : MUTED, fontFamily: MONO }}>
                      {item.valor ?? "sigiloso"}
                    </span>
                    <span className="hidden sm:block text-[11px] tabular-nums text-right" style={{ color: prazo.vencido ? "#ff8a80" : MUTED, fontFamily: MONO }}>
                      {prazo.text}
                    </span>
                    <span className="justify-self-end" style={{ color: MUTED }}>
                      {isOpen ? <ChevronUp className="w-4 h-4" style={{ color: SIGNAL }} /> : <ChevronDown className="w-4 h-4" />}
                    </span>
                    {/* mobile: meta embaixo */}
                    <span className="sm:hidden col-span-2 flex items-center gap-3 text-[11px]" style={{ color: MUTED, fontFamily: MONO }}>
                      <span style={{ color: SIGNAL }}>{item.modalidade.toLowerCase()}</span>
                      <span>{item.valor ?? "sigiloso"}</span>
                      <span style={{ color: prazo.vencido ? "#ff8a80" : MUTED }}>fecha {prazo.text}</span>
                      {idx === 0 && <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: SIGNAL }} />}
                    </span>
                  </div>
                </button>

                {isOpen && (
                  <div style={{ borderTop: `1px solid ${EDGE}`, background: PANEL2 }}>
                    <div className="px-5 py-4">
                      <div className="flex items-center justify-between mb-3">
                        <p className="text-[12px] font-semibold flex items-center gap-1.5" style={{ color: MUTED }}>
                          <CheckCircle className="w-3.5 h-3.5" style={{ color: SIGNAL }} />
                          O que a leitura extrai — 8 blocos por edital
                        </p>
                        <a href={item.pncpUrl} target="_blank" rel="noopener noreferrer"
                          className="flex items-center gap-1.5 text-[11px] hover:text-white transition-colors" style={{ color: MUTED, fontFamily: MONO }}>
                          ver no PNCP <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                      <div className="space-y-1.5">
                        {BLOCOS_IA.map((bloco) => (
                          <div key={bloco.label}
                            className={`rounded transition-all ${bloco.blur ? "blur-[3px] pointer-events-none select-none" : ""}`}
                            style={{
                              border: `1px solid ${bloco.desbloqueado ? "rgba(56,217,169,0.3)" : EDGE}`,
                              background: bloco.desbloqueado ? "rgba(56,217,169,0.06)" : "rgba(255,255,255,0.02)",
                            }}>
                            <div className="flex items-center px-4 py-2 text-[12px]"
                              style={{ color: bloco.desbloqueado ? "#9ee8cf" : MUTED }}>
                              {bloco.desbloqueado
                                ? <CheckCircle className="w-3.5 h-3.5 mr-2 flex-shrink-0" style={{ color: SIGNAL }} />
                                : <Lock className="w-3.5 h-3.5 mr-2 flex-shrink-0" style={{ color: MUTED }} />}
                              <span className={bloco.desbloqueado ? "font-medium" : ""}>{bloco.label}</span>
                            </div>
                            {bloco.desbloqueado && (
                              <div className="px-4 pb-3">
                                <p className="text-[12px] leading-relaxed" style={{ color: "#9ee8cf" }}>
                                  {geraResumo(item)}
                                </p>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                      <div className="mt-4 flex items-center justify-between flex-wrap gap-3">
                        <ItemLeadCapture objeto={item.objeto} />
                      </div>
                      <div className="mt-3 rounded-md p-5 text-center"
                        style={{ background: "rgba(240,122,10,0.07)", border: "1px solid rgba(240,122,10,0.3)" }}>
                        <p className="font-semibold text-[15px] mb-1" style={{ color: INK }}>A análise completa fica dentro da conta</p>
                        <p className="text-[12px] mb-4" style={{ color: MUTED }}>
                          Habilitação, riscos, checklist e a recomendação final — 7 dias grátis para ver nos seus editais.
                        </p>
                        <a href="/signup"
                          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-md font-bold text-white text-[13px] transition-opacity hover:opacity-90"
                          style={{ background: ACCENT }}>
                          Começar os 7 dias grátis <ArrowRight className="w-4 h-4" />
                        </a>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {!loading && items.length > 0 && (
          <p className="text-[11px] mt-4 flex items-center gap-2" style={{ color: MUTED, fontFamily: MONO }}>
            <span>dados públicos do PNCP · atualização automática a cada 30s</span>
            <button onClick={() => { void fetchLatest(true); }} className="hover:text-white transition-colors focus:outline-none focus-visible:ring-1 rounded" title="Atualizar">
              <RefreshCw className="w-3 h-3" />
            </button>
          </p>
        )}
      </div>
    </section>
  );
}

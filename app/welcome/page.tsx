"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { trackActivity } from "@/lib/funnel-tracking";
import { Button } from "@/components/ui/button";
import {
  ArrowRight, Loader2, CheckCircle2,
  FileCheck, Package, CalendarDays, Building2,
  Landmark, Zap, ChevronRight, ChevronLeft,
  TrendingUp, Bell, Sparkles, ArrowUpRight,
  ChevronDown, ChevronUp, Tag, Boxes, Eye, EyeOff,
  Clock, AlertCircle, Users, MapPin, Plus, X, Phone,
} from "lucide-react";

// ── Tipos ────────────────────────────────────────────────────────────────────

interface PncpResult {
  orgao: string; orgaoCnpj: string; objeto: string;
  valorEstimado: number | null; dataPublicacao: string | null;
  dataEncerramento: string | null; modalidade?: string;
  uf: string | null; pncpUrl: string;
}

interface AtaRecente {
  orgao: string; uf: string; objeto: string; valor: number;
  totalItens: number; dataPublicacao: string | null;
  vigenciaInicio: string | null; vigenciaFim: string | null; url: string | null;
}

interface EmpenhoItem {
  quantity: number; valorTotal: number; valorUnitario: number;
  ataItem: { valorUnitario: number; marca: string | null; modelo: string | null; quantidadeContratada: number; bidItem: { description: string; unit: string | null } };
}

interface Empenho {
  id: string; numero: string | null; data: string | null;
  obs: string | null; status?: string;
  ata: { numero?: string; secretaria?: string; departamento?: string; proposal?: { bid?: { orgao?: string; title?: string; description?: string } } };
  items: EmpenhoItem[];
}

interface PcaMatch {
  id: string; orgaoCnpj: string; orgaoNome: string;
  descricao: string; valorTotal: number | null;
  categoriaItem: string | null; dataDesejada: string | null;
  matchedKeyword: string | null; pncpOrgaoUrl: string | null;
  sequencialPca: number | null; numeroItem: number | null;
}

interface ItemCompra {
  numeroItem: number | null;
  descricao: string;
  marca: string | null;
  modelo: string | null;
  valorUnitario: number | null;
  valorTotal: number | null;
  quantidade: number | null;
  unidadeMedida: string | null;
  situacao: string | null;
  materialOuServico: string | null;
}

interface PncpContratoCompleto {
  id: string; orgao: string; uf: string; municipio: string; objeto: string; valor: number;
  tipo: string; modalidade?: string; numeroContrato: string | null; processo: string | null;
  fornecedor: string | null; totalItens: number; itens: ItemCompra[];
  marcaPrincipal: string | null; modeloPrincipal: string | null;
  dataPublicacao: string | null; vigenciaInicio: string | null; vigenciaFim: string | null; url: string | null;
  numeroControlePNCP?: string | null;
  internalPath?: string | null;
}

interface SetupData {
  ok?: boolean; empty?: boolean; reason?: string;
  cnpj?: string; empresa?: string; uf?: string;
  cnae?: string | null; cnaeDescricao?: string | null;
  stats?: { contratos: number; atas: number; contratosReais: number; valorTotal: number; orgaos: number; keywordsConfiguradas: number; empenhos: number };
  keywords?: string[];
  orgaos?: string[];
  concorrentes?: Array<{ cnpj: string; nome: string; contratos: number; valor?: number; orgaos?: string[] }>;
  atasRecentes?: AtaRecente[];
  todosContratos?: PncpContratoCompleto[];
  todosEmpenhos?: Empenho[];
}

type WizardStep = "loading" | 1 | 2 | 3 | 4 | 5 | 6;

const BR_UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS",
  "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC",
  "SP", "SE", "TO",
];

const SETUP_STEPS = [
  { label: "Verificando sua conta...", done: "Conta verificada" },
  { label: "Buscando histórico de contratos...", done: "Histórico carregado" },
  { label: "Identificando seu segmento...", done: "Segmento identificado" },
  { label: "Buscando editais abertos...", done: "Editais encontrados" },
  { label: "Mapeando futuras licitações...", done: "PCA mapeado" },
];

function fetchWithTimeout(url: string, ms: number, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ms);
  return fetch(url, { ...init, signal: controller.signal }).finally(() => clearTimeout(timeout));
}

function fmtValor(v: number) {
  if (v >= 1_000_000) return `R$ ${(v / 1_000_000).toFixed(1).replace(".", ",")}M`;
  if (v >= 1_000) return `R$ ${(v / 1_000).toFixed(0)}k`;
  return `R$ ${v.toLocaleString("pt-BR")}`;
}
function fmtDate(s: string | null) {
  if (!s) return "";
  try { return new Date(s).toLocaleDateString("pt-BR"); } catch { return s; }
}
function fmtCurrency(v: number | null) {
  if (!v) return "";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(v);
}

// ── Componente principal ─────────────────────────────────────────────────────

export default function WelcomePage() {
  const router = useRouter();

  const [step, setStep] = useState<WizardStep>("loading");
  const [currentStep, setCurrentStep] = useState(0);
  const [doneSteps, setDoneSteps] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [streamLogs, setStreamLogs] = useState<string[]>([]);
  const fetchedRef = useRef(false);
  const stepTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [setupData, setSetupData] = useState<SetupData | null>(null);
  const [firstName, setFirstName] = useState("");
  const [empenhos, setEmpenhos] = useState<Empenho[]>([]);
  const [editais, setEditais] = useState<PncpResult[]>([]);
  const [pcaMatches, setPcaMatches] = useState<PcaMatch[]>([]);

  const [loadingEditais, setLoadingEditais] = useState(false);
  const [loadingPca, setLoadingPca] = useState(false);
  // "ok" = busca concluída (com ou sem resultados); "timeout" = PNCP demorou demais; "error" = falha
  const [editaisStatus, setEditaisStatus] = useState<"ok" | "timeout" | "error">("ok");
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [filtroTipo, setFiltroTipo] = useState<"todos" | "contratos" | "atas" | "empenhos">("todos");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // ── WhatsApp (passo final — completa o cadastro) ──
  const [whatsNumber, setWhatsNumber] = useState("");
  const [savingWhats, setSavingWhats] = useState(false);
  const [whatsError, setWhatsError] = useState<string | null>(null);

  // ── Senha (fluxo passwordless) ──
  const [mustSetPassword, setMustSetPassword] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ password: "", show: false });
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSaved, setPasswordSaved] = useState(false);

  // ── Configuração do radar (passo 2) — escolha do usuário ──
  const [selKws, setSelKws] = useState<string[]>([]);
  const [kwInput, setKwInput] = useState("");
  const [selUfs, setSelUfs] = useState<string[]>([]); // [] = Brasil todo
  const [cidadeSel, setCidadeSel] = useState("");
  const [cidadeOpts, setCidadeOpts] = useState<string[]>([]);
  const [savingRadar, setSavingRadar] = useState(false);
  const [radarError, setRadarError] = useState<string | null>(null);
  const [radarConfigured, setRadarConfigured] = useState(false);

  // Pré-seleciona o que o auto-setup detectou (keywords do CNAE + UF da org)
  useEffect(() => {
    if (!setupData || radarConfigured) return;
    setSelKws((prev) => prev.length ? prev : (setupData.keywords ?? []).slice(0, 8));
    setSelUfs((prev) => prev.length ? prev : (setupData.uf ? [setupData.uf] : []));
  }, [setupData, radarConfigured]);

  // Autocomplete IBGE de cidades — só faz sentido com exatamente 1 UF
  useEffect(() => {
    if (selUfs.length !== 1) { setCidadeOpts([]); return; }
    fetch(`/api/pncp-notifications/cidades?uf=${encodeURIComponent(selUfs[0])}`)
      .then((r) => r.json())
      .then((d) => setCidadeOpts(d.cidades ?? []))
      .catch(() => setCidadeOpts([]));
  }, [selUfs]);

  // Tracka cada passo do wizard — responde "onde o usuário parou" no /admin/funnel
  const lastTrackedStep = useRef<string | null>(null);
  useEffect(() => {
    const key = String(step);
    if (step === "loading" || lastTrackedStep.current === key) return;
    lastTrackedStep.current = key;
    fetch("/api/funnel/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "welcome:step_viewed",
        stage: "activation",
        data: { step: key },
      }),
    }).catch(() => {});
  }, [step]);

  // Verifica se precisa definir senha (fluxo passwordless do email)
  useEffect(() => {
    fetch("/api/auth/set-password")
      .then(r => r.json())
      .then(d => {
        if (d.mustSetPassword) setMustSetPassword(true);
      })
      .catch(() => {});
  }, []);

  // WhatsApp já salvo (veio do cadastro público) → pré-preenche pra confirmar.
  // O telefone da Receita pode ser fixo/antigo — exibir pra confirmar edita
  // quem tá errado sem custar nada pra quem tá certo.
  useEffect(() => {
    fetch("/api/settings/notifications")
      .then(r => r.json())
      .then(d => { if (d.whatsappNumber) setWhatsNumber(formatWhatsapp(d.whatsappNumber)); })
      .catch(() => {});
  }, []);

  function formatWhatsapp(v: string) {
    const d = v.replace(/\D/g, "").slice(0, 11);
    if (d.length <= 2) return d.length ? `(${d}` : "";
    if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }

  const whatsDigits = whatsNumber.replace(/\D/g, "");
  // Celular BR com WhatsApp: DDD(2) + 9 + 8 dígitos. Fixo não recebe zap.
  const whatsValido = whatsDigits.length === 11 && whatsDigits[2] === "9";

  async function saveWhats(): Promise<boolean> {
    setWhatsError(null);
    setSavingWhats(true);
    try {
      const res = await fetch("/api/settings/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ whatsappNumber: whatsNumber }),
      });
      if (!res.ok) {
        setWhatsError("Não foi possível salvar. Tente novamente.");
        return false;
      }
      trackActivity("onboarding:whatsapp", {});
      return true;
    } catch {
      setWhatsError("Falha de conexão. Tente novamente.");
      return false;
    } finally {
      setSavingWhats(false);
    }
  }

  // Força de senha (0-4)
  function passwordStrength(pw: string): number {
    let s = 0;
    if (pw.length >= 8) s++;
    if (pw.length >= 12) s++;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
    if (/\d/.test(pw) && /[^a-zA-Z0-9]/.test(pw)) s++;
    return Math.min(4, s);
  }

  async function handleSetPassword() {
    setPasswordError(null);
    if (passwordForm.password.length < 8) {
      setPasswordError("A senha deve ter pelo menos 8 caracteres.");
      return;
    }
    setPasswordSaving(true);
    try {
      const res = await fetch("/api/auth/set-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: passwordForm.password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPasswordError(data.error ?? "Erro ao definir senha.");
        return;
      }
      setPasswordSaved(true);
      setMustSetPassword(false);
      trackActivity("onboarding:password_set", {});
    } catch {
      setPasswordError("Erro de conexão. Tente novamente.");
    } finally {
      setPasswordSaving(false);
    }
  }

  // Safety timeout - aumentado para 60s (busca PNCP pode demorar)
  useEffect(() => {
    const safety = setTimeout(() => {
      if (step === "loading") {
        console.warn("[welcome] Safety timeout atingido - avançando para step 1");
        if (stepTimerRef.current) clearInterval(stepTimerRef.current);
        setDoneSteps(new Set([0, 1, 2, 3, 4]));
        setStep(1);
      }
    }, 60_000);
    return () => clearTimeout(safety);
  }, [step]);

  // Carrega dados via SSE (Server-Sent Events) com logs em tempo real
  useEffect(() => {
    if (fetchedRef.current) return;
    fetchedRef.current = true;

    console.log("[welcome] ✅ Iniciando carregamento via SSE...");

    // Busca init em paralelo (não bloqueia)
    fetchWithTimeout("/api/welcome/init", 8_000)
      .then((r) => r.json())
      .then((init) => {
        if (init && !init?.error) {
          setFirstName(init?.user?.name?.split(" ")[0] || "");
          // Clarity: sessão autenticada nomeada (empresa + email) —
          // replays do funil ficam identificáveis por usuário
          try {
            const cl = (window as any).clarity;
            if (typeof cl === "function" && init?.user?.email) {
              cl("identify", init.user.email, undefined, undefined, init.org?.name || init.user.name);
              cl("set", "empresa", init.org?.name ?? "");
              cl("set", "etapa", "welcome");
            }
          } catch {}
        }
      })
      .catch(() => null);

    // Conecta ao SSE via fetch (EventSource não funciona bem com Next.js)
    const abortCtrl = new AbortController();
    let streamReceived = false;
    
    // Timeout: se o stream não enviar nada em 8s, aborta e usa fallback
    const streamTimeout = setTimeout(() => {
      if (!streamReceived) {
        console.warn("[welcome] Stream timeout - usando fallback");
        abortCtrl.abort();
      }
    }, 8_000);

    fetch("/api/welcome/stream", { signal: abortCtrl.signal })
      .then(async (response) => {
        if (!response.ok || !response.body) throw new Error("Stream falhou");
        
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let currentEvent = "";
        let gotComplete = false;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          streamReceived = true;
          clearTimeout(streamTimeout);

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            if (line.startsWith("event: ")) {
              currentEvent = line.slice(7).trim();
            } else if (line.startsWith("data: ") && currentEvent) {
              try {
                const data = JSON.parse(line.slice(6));
                
                if (currentEvent === "log") {
                  console.log("[welcome] [stream]", data.message);
                  setStreamLogs((prev) => [...prev, data.message]);
                  if (data.step !== undefined) {
                    setCurrentStep(data.step);
                    setDoneSteps((prev) => {
                      const next = new Set(prev);
                      for (let i = 0; i < data.step; i++) next.add(i);
                      return next;
                    });
                  }
                } else if (currentEvent === "preview") {
                  // Preview instantâneo — mostra dados do contrato do email antes do PNCP terminar
                  console.log("[welcome] [stream] Preview:", data);
                  if (data?.empresa || data?.orgao) {
                    setSetupData((prev) => ({ ...prev, ...data }));
                  }
                } else if (currentEvent === "complete") {
                  gotComplete = true;
                  console.log("[welcome] [stream] Complete:", data);
                  setDoneSteps(new Set([0, 1, 2, 3, 4]));
                  setSetupData(data || { ok: false, empty: true });
                  if (data?.todosEmpenhos) setEmpenhos(data.todosEmpenhos);
                  
                  // Busca editais — usa todas as keywords (OR) e UF da organização
                  fetchEditais(data?.keywords ?? [], data?.uf ? `&uf=${encodeURIComponent(data.uf)}` : "");

                  // Busca PCA on-the-fly (busca nos órgãos do cache da empresa)
                  setLoadingPca(true);
                  fetchWithTimeout("/api/welcome/pca-scan", 90_000)
                    .then((r) => r.json())
                    .then((d) => setPcaMatches(d.matches ?? []))
                    .catch(() => null)
                    .finally(() => setLoadingPca(false));
                  
                  setTimeout(() => setStep(1), 500);
                } else if (currentEvent === "error") {
                  console.error("[welcome] [stream] Server error:", data.message);
                }
              } catch (e) {
                console.error("[welcome] [stream] Parse error:", e);
              }
              currentEvent = "";
            }
          }
        }

        // Stream terminou sem evento complete (timeout Vercel, erro silencioso, etc.)
        if (!gotComplete) {
          console.warn("[welcome] [stream] Stream encerrou sem complete — fallback auto-setup");
          fetchWithTimeout("/api/welcome/auto-setup", 30_000)
            .then((r) => r.json())
            .then((setup) => {
              setDoneSteps(new Set([0, 1, 2, 3, 4]));
              setSetupData(setup || { ok: false, empty: true });
              if (setup?.todosEmpenhos) setEmpenhos(setup.todosEmpenhos);
              setTimeout(() => setStep(1), 500);
            })
            .catch(() => {
              setDoneSteps(new Set([0, 1, 2, 3, 4]));
              setTimeout(() => setStep(1), 1000);
            });
        }
      })
      .catch((err) => {
        if (err.name === "AbortError") return;
        console.error("[welcome] [stream] Fetch error:", err);
        
        // Fallback: tenta auto-setup tradicional
        console.log("[welcome] [stream] Fallback para auto-setup...");
        fetchWithTimeout("/api/welcome/auto-setup", 15_000)
          .then((r) => r.json())
          .then((setup) => {
            setDoneSteps(new Set([0, 1, 2, 3, 4]));
            setSetupData(setup || { ok: false, empty: true });
            if (setup?.todosEmpenhos) setEmpenhos(setup.todosEmpenhos);
            setTimeout(() => setStep(1), 500);
          })
          .catch(() => {
            setError("Erro ao carregar dados. Tente novamente.");
            setDoneSteps(new Set([0, 1, 2, 3, 4]));
            setTimeout(() => setStep(1), 1000);
          });
      });

    return () => {
      abortCtrl.abort();
      clearTimeout(streamTimeout);
    };
  }, []);

  const stats = setupData?.stats;
  const contratos = setupData?.atasRecentes ?? [];
  const valorTotal = stats?.valorTotal ?? 0;
  // Plano único: Profissional R$ 197
  const plano = "PROFESSIONAL";
  const preco = 197;
  const planoLabel = "Profissional";

  async function handleCheckout(billingType: "PIX" | "CREDIT_CARD") {
    setCheckoutLoading(true);
    trackActivity("checkout:clicked", { plan: plano, period: "monthly", method: billingType, source: "welcome" });
    // PIX no Checkout Pro exige conta Mercado Pago do comprador — o erro
    // acontece dentro da tela do MP, invisível pra nós (foi o que a medsaude
    // relatou). O Payment Brick gera o QR inline, sem login, e ainda
    // rastreia payment:submitted/rejected.
    if (billingType === "PIX") {
      window.location.href = "/checkout/professional";
      return;
    }
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: plano, period: "monthly", billingType }),
      });
      const data = await res.json();
      if (data.url) { window.location.href = data.url; return; }
      trackActivity("checkout:error", { plan: plano, method: billingType, source: "welcome", reason: data.error ?? "no_url", status: res.status });
      alert(data.error ?? "Erro ao iniciar pagamento");
    } catch { 
      trackActivity("checkout:error", { plan: plano, method: billingType, source: "welcome", reason: "network" });
      alert("Erro de conexão. Tente novamente."); 
    }
    finally { setCheckoutLoading(false); }
  }

  // Busca editais abertos — usado no load inicial e re-busca após o usuário
  // configurar o radar (passo 2). ufParam já vem formatado ("&uf=RO" / "&uf=*").
  function fetchEditais(kws: string[], ufParam: string) {
    const termoParams = kws.slice(0, 5).map((k) => `termo=${encodeURIComponent(k)}`).join("&");
    setLoadingEditais(true);
    setEditaisStatus("ok");
    fetchWithTimeout(`/api/welcome/scan?${termoParams || "termo=material"}${ufParam}`, 45_000)
      .then((r) => r.json())
      .then((d) => { setEditais(d.results ?? []); setEditaisStatus("ok"); })
      .catch((err) => {
        // AbortError = timeout do fetchWithTimeout; outros = falha real
        setEditaisStatus(err?.name === "AbortError" ? "timeout" : "error");
        setEditais([]);
      })
      .finally(() => setLoadingEditais(false));
  }

  // Salva a escolha do radar (keywords + UFs + cidade) e re-busca editais/PCA
  // com o perfil real do usuário antes de mostrar o passo de editais.
  async function applyRadarConfig(): Promise<boolean> {
    if (radarConfigured) return true;
    if (selKws.length === 0) {
      setRadarError("Escolha pelo menos uma palavra-chave para monitorar.");
      return false;
    }
    setSavingRadar(true);
    setRadarError(null);
    try {
      const r = await fetchWithTimeout("/api/welcome/config-radar", 20_000, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keywords: selKws, ufs: selUfs, cidade: cidadeSel || null }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        setRadarError(d.error ?? "Não foi possível salvar. Tente novamente.");
        return false;
      }
      setRadarConfigured(true);
      // Re-busca editais com a escolha real — multi-UF vai como "RO,AC",
      // Brasil todo vai como "*" (nacional explícito, sem fallback pra org).
      const ufParam = selUfs.length === 0 ? "&uf=*" : `&uf=${encodeURIComponent(selUfs.join(","))}`;
      fetchEditais(selKws, ufParam);
      // PCA lê as keywords salvas no banco — re-busca pra refletir a escolha
      setLoadingPca(true);
      fetchWithTimeout("/api/welcome/pca-scan", 90_000)
        .then((res) => res.json())
        .then((d) => setPcaMatches(d.matches ?? []))
        .catch(() => null)
        .finally(() => setLoadingPca(false));
      return true;
    } catch {
      setRadarError("Falha de conexão. Tente novamente.");
      return false;
    } finally {
      setSavingRadar(false);
    }
  }

  async function nextStep() {
    // Passo 2 (WhatsApp) é obrigatório e vem cedo — quem abandonava o
    // wizard nos passos de preview ficava sem canal de contato e o
    // Gabriel nunca alcançava. Só celular com 9º dígito (isMobileBR).
    if (step === 2) {
      if (!whatsValido) {
        setWhatsError("Digite um celular com WhatsApp: DDD + 9 + número.");
        return;
      }
      const ok = await saveWhats();
      if (!ok) return;
      trackActivity("onboarding:step", { from: 2, to: 3 });
      setStep(3);
      return;
    }
    // Passo 3 (config do radar) só avança depois de salvar — o passo 4
    // mostra editais filtrados pela escolha real do usuário.
    if (step === 3) {
      const ok = await applyRadarConfig();
      if (!ok) return;
      trackActivity("onboarding:step", { from: 3, to: 4 });
      setStep(4);
      return;
    }
    trackActivity("onboarding:step", { from: step, to: step === 5 && !mustSetPassword ? "app" : Number(step) + 1 });
    if (step === 1) setStep(2);
    else if (step === 4) setStep(5);
    else if (step === 5) {
      trackActivity("onboarding:completed", {});
      if (mustSetPassword) setStep(6);
      else router.push("/");
    }
    else if (step === 6) { trackActivity("onboarding:completed", {}); router.push("/"); }
  }

  function prevStep() {
    if (step === 2) setStep(1);
    else if (step === 3) setStep(2);
    else if (step === 4) setStep(3);
    else if (step === 5) setStep(4);
    else if (step === 6) setStep(5);
  }

  // ── LOADING ────────────────────────────────────────────────────────────────
  if (step === "loading") {
    return (
      <div className="min-h-screen bg-[#033872] flex items-center justify-center p-4">
        <style>{`@keyframes laShimmer{0%{transform:translateX(-100%)}100%{transform:translateX(220%)}}`}</style>
        {/* grid + glow sutis — mesma textura do /convite */}
        <div className="pointer-events-none fixed inset-0" style={{
          backgroundImage: "linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px)",
          backgroundSize: "72px 72px",
          opacity: 0.35,
          maskImage: "radial-gradient(ellipse 90% 60% at 50% 0%, black 30%, transparent 100%)",
          WebkitMaskImage: "radial-gradient(ellipse 90% 60% at 50% 0%, black 30%, transparent 100%)",
        }} />
        <div className="pointer-events-none fixed inset-0" style={{ background: "radial-gradient(ellipse 60% 40% at 50% -10%, rgba(56,217,169,0.08), transparent 70%)" }} />

        <div className="relative w-full max-w-2xl">
          <div className="text-center mb-10">
            <Image src="/logo_oficial.png" alt="LiciteAgora" width={200} height={67} className="h-11 w-auto object-contain mx-auto" priority unoptimized />
          </div>

          <div className="text-center mb-8">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#38d9a9] mb-3">ativando seu radar</p>
            <h1 className="text-3xl sm:text-4xl font-black text-[#e8ecf4] leading-tight">
              {firstName ? `${firstName}, seu painel está sendo montado` : "Seu painel está sendo montado"}
            </h1>
            <p className="text-sm sm:text-base text-[#8a93a8] mt-3 max-w-md mx-auto leading-relaxed">
              O mesmo radar que encontrou sua empresa no PNCP está organizando
              editais, concorrentes e preços do seu segmento — em um lugar só.
            </p>
          </div>

          <div className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-2xl p-6 sm:p-8" style={{ boxShadow: "0 8px 32px rgba(0,0,0,0.35)" }}>
            <div className="flex items-center justify-between mb-4">
              <p className="text-sm font-semibold text-[#e8ecf4]">Preparando tudo para você</p>
              <p className="text-sm font-mono font-bold text-[#38d9a9] tabular-nums">
                {Math.min(100, Math.round((doneSteps.size / SETUP_STEPS.length) * 100))}%
              </p>
            </div>

            <div className="h-2 bg-[rgba(255,255,255,0.08)] rounded-full overflow-hidden mb-7">
              <div className="relative h-full bg-[#38d9a9] rounded-full transition-all duration-700 overflow-hidden" style={{ width: `${Math.min(100, (doneSteps.size / SETUP_STEPS.length) * 100)}%` }}>
                <div className="absolute inset-y-0 w-1/2" style={{ background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.45), transparent)", animation: "laShimmer 1.6s ease-in-out infinite" }} />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-x-8 gap-y-3">
              {SETUP_STEPS.map((s, idx) => {
                const done = doneSteps.has(idx);
                const active = idx === currentStep && !done;
                return (
                  <div key={idx} className={`flex items-center gap-3 transition-opacity duration-500 ${idx > currentStep ? "opacity-25" : "opacity-100"}`}>
                    <div className={`relative w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 transition-colors duration-300 ${done ? "bg-[#38d9a9]" : active ? "bg-[#38d9a9]" : "bg-[rgba(255,255,255,0.10)]"}`}>
                      {active && <span className="absolute inset-0 rounded-full bg-[#38d9a9] animate-ping opacity-40" />}
                      {done ? <CheckCircle2 className="w-3 h-3 text-[#02264b]" /> :
                       active ? <Loader2 className="w-3 h-3 text-[#02264b] animate-spin" /> :
                       <div className="w-1.5 h-1.5 rounded-full bg-[#525b70]" />}
                    </div>
                    <span className={`text-sm transition-colors duration-300 ${done ? "text-[#38d9a9]" : active ? "text-[#38d9a9]" : "text-[#525b70]"}`}>
                      {done ? s.done : s.label}
                    </span>
                  </div>
                );
              })}
            </div>

            {streamLogs.length > 0 && (
              <div className="mt-6 bg-[#011d3a] border border-[rgba(255,255,255,0.06)] rounded-lg p-3 max-h-32 overflow-y-auto">
                {streamLogs.map((log, idx) => (
                  <div key={idx} className="text-xs font-mono text-[#38d9a9] leading-relaxed">
                    <span className="text-[#525b70]">{'>'}</span> {log}
                  </div>
                ))}
              </div>
            )}
          </div>
          <p className="text-center text-xs text-[#8a93a8] mt-4">Buscando seus dados no PNCP — leva menos de 1 minuto.</p>
        </div>
      </div>
    );
  }

  // ── LAYOUT COMUM DOS PASSOS ──────────────────────────────────────────────────
  const totalSteps = mustSetPassword ? 6 : 5;
  const StepLayout = ({ children, stepNum, title, subtitle, busy }: { children: React.ReactNode; stepNum: number; title: string; subtitle: string; busy?: boolean }) => (
    <div className="min-h-screen bg-[#033872]">
      <header className="border-b border-[rgba(255,255,255,0.08)] bg-[#02264b]/80 backdrop-blur-sm sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">
          <Image src="/logo_oficial.png" alt="LiciteAgora" width={140} height={47} className="h-8 w-auto object-contain" priority unoptimized />
          <div className="flex items-center gap-2">
            {Array.from({ length: totalSteps }, (_, i) => i + 1).map((n) => (
              <div key={n} className={`flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold ${
                n === stepNum ? "bg-[#f07a0a] text-white" : n < stepNum ? "bg-[#38d9a9] text-white" : "bg-[rgba(255,255,255,0.10)] text-[#8a93a8]"
              }`}>
                {n < stepNum ? <CheckCircle2 className="w-3.5 h-3.5" /> : n}
              </div>
            ))}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 sm:py-10">
        <div className="text-center mb-8">
          <p className="text-xs font-bold text-[#60a5fa] uppercase tracking-wider mb-2">Passo {stepNum} de {totalSteps}</p>
          <h1 className="text-2xl sm:text-4xl font-black text-[#e8ecf4] leading-tight">{title}</h1>
          <p className="text-sm text-[#8a93a8] mt-2 max-w-lg mx-auto">{subtitle}</p>
        </div>

        {children}

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mt-8 max-w-2xl mx-auto">
          <Button
            variant="outline"
            onClick={prevStep}
            disabled={stepNum === 1}
            className="h-12 px-6 rounded-xl border-[rgba(255,255,255,0.15)] text-[#c3cad9] font-semibold w-full sm:w-auto"
          >
            <ChevronLeft className="w-4 h-4 mr-1 shrink-0" /> Voltar
          </Button>
          <Button
            onClick={nextStep}
            disabled={busy}
            className="h-12 px-8 bg-[#f07a0a] hover:bg-[#d97706] text-white font-bold rounded-xl w-full sm:w-auto"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <>{stepNum === totalSteps ? "Começar a usar" : "Próximo"} <ArrowRight className="w-4 h-4 ml-1 shrink-0" /></>}
          </Button>
        </div>
      </main>
    </div>
  );

  // ── PASSO 1: CONTRATOS IMPORTADOS DO PNCP ──────────────────────────────────
  const todosContratos = setupData?.todosContratos ?? [];
  const hasHistory = todosContratos.length > 0 || empenhos.length > 0;

  const contratosFiltrados = todosContratos.filter((c) => {
    if (filtroTipo === "todos") return true;
    if (filtroTipo === "atas") return c.tipo === "ATA";
    if (filtroTipo === "contratos") return c.tipo !== "ATA";
    return true;
  });

  const totalContratos = todosContratos.filter((c) => c.tipo !== "ATA").length;
  const totalAtas = todosContratos.filter((c) => c.tipo === "ATA").length;

  if (step === 1) {
    return (
      <StepLayout
        stepNum={1}
        title={setupData?.empresa ? `Bem-vindo, ${setupData.empresa.split(" ")[0]}!` : "Bem-vindo ao LiciteAgora!"}
        subtitle={hasHistory ? `Encontrei ${todosContratos.length} contratos/ATAs e ${empenhos.length} empenhos do seu CNPJ no PNCP.` : "Vamos configurar sua conta para encontrar as melhores oportunidades."}
      >
        {hasHistory ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 max-w-4xl mx-auto">
              {[
                { icon: <FileCheck className="w-5 h-5 text-[#60a5fa]" />, value: totalContratos, label: "contratos" },
                { icon: <Package className="w-5 h-5 text-[#38d9a9]" />, value: totalAtas, label: "ATAs" },
                { icon: <TrendingUp className="w-5 h-5 text-[#a78bfa]" />, value: fmtValor(stats?.valorTotal ?? 0), label: "valor total" },
                { icon: <Building2 className="w-5 h-5 text-[#fbbf24]" />, value: empenhos.length, label: "empenhos" },
              ].map((s, i) => (
                <div key={i} className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-2xl p-4 text-center shadow-sm">
                  <div className="flex justify-center mb-1.5">{s.icon}</div>
                  <div className="text-2xl font-black text-[#e8ecf4]">{s.value}</div>
                  <div className="text-xs text-[#8a93a8] mt-0.5">{s.label}</div>
                </div>
              ))}
            </div>

            {setupData?.concorrentes && setupData.concorrentes.length > 0 && (
              <div className="max-w-4xl mx-auto mb-4 bg-[#02264b] border border-[rgba(240,122,10,0.35)] rounded-2xl p-5 shadow-sm">
                <div className="flex items-center gap-2 mb-1">
                  <Users className="w-4 h-4 text-[#f07a0a]" />
                  <h3 className="text-sm font-bold text-[#e8ecf4]">Quem disputou — e venceu — as mesmas licitações que você</h3>
                </div>
                <p className="text-[11px] text-[#8a93a8] mb-3">Fornecedores que levaram itens das mesmas licitações em que sua empresa venceu. É com eles que você compete.</p>
                <div className="grid sm:grid-cols-2 gap-2">
                  {setupData.concorrentes.map((c) => (
                    <div key={c.cnpj} className="flex items-center justify-between gap-3 bg-[#011d3a] rounded-lg px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#e8ecf4] truncate">{c.nome}</p>
                        {c.orgaos?.[0] && <p className="text-[11px] text-[#525b70] truncate">{c.orgaos[0]}</p>}
                      </div>
                      <div className="text-right shrink-0">
                        {c.valor != null && c.valor > 0 && (
                          <p className="text-sm font-bold text-[#f07a0a] tabular-nums">{fmtValor(c.valor)}</p>
                        )}
                        <p className="text-[11px] text-[#38d9a9] tabular-nums">
                          {c.contratos} {c.contratos === 1 ? "contrato" : "contratos"}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-center gap-2 mb-4 flex-wrap">
              {[
                { id: "todos", label: "Todos", count: todosContratos.length },
                { id: "contratos", label: "Contratos", count: totalContratos },
                { id: "atas", label: "ATAs", count: totalAtas },
                { id: "empenhos", label: "Empenhos", count: empenhos.length },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFiltroTipo(f.id as any)}
                  className={`px-4 py-2 rounded-full text-sm font-semibold transition-colors ${
                    filtroTipo === f.id
                      ? "bg-[#f07a0a] text-white"
                      : "bg-[#02264b] border border-[rgba(255,255,255,0.08)] text-[#8a93a8] hover:bg-[#011d3a]"
                  }`}
                >
                  {f.label} <span className="ml-1 opacity-70">({f.count})</span>
                </button>
              ))}
            </div>

            {(filtroTipo === "todos" || filtroTipo === "contratos" || filtroTipo === "atas") && (
              <div className="max-w-5xl mx-auto">
                <h3 className="text-sm font-bold text-[#c3cad9] mb-3 flex items-center gap-2">
                  <FileCheck className="w-4 h-4 text-[#60a5fa]" />
                  {filtroTipo === "atas" ? "ATAs" : filtroTipo === "contratos" ? "Contratos" : "Contratos e ATAs"}
                  <span className="text-xs font-normal text-[#525b70] ml-auto">{contratosFiltrados.length} registros</span>
                </h3>
                <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                  {contratosFiltrados.map((c) => {
                    const isExpanded = expandedId === c.id;
                    return (
                    <div key={c.id} className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-2xl overflow-hidden hover:shadow-md transition-all">
                      <div
                        className={`p-4 group ${c.numeroControlePNCP ? "cursor-pointer hover:bg-[rgba(255,255,255,0.02)]" : ""}`}
                        onClick={() => {
                          if (c.internalPath) { router.push(c.internalPath); return; }
                          const m = (c.numeroControlePNCP ?? "").match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
                          if (m) router.push(`/homologacao/${m[1]}/${m[3]}/${parseInt(m[2], 10)}`);
                        }}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1.5">
                              <Building2 className="w-3.5 h-3.5 text-[#525b70] shrink-0" />
                              <p className="text-xs font-medium text-[#8a93a8] truncate min-w-0">
                                {c.orgao}{c.uf && <span className="text-[#525b70]"> · {c.uf}</span>}
                                {c.municipio && <span className="text-[#525b70]"> · {c.municipio}</span>}
                              </p>
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ml-auto shrink-0 ${
                                c.tipo === "ATA" ? "bg-[rgba(56,217,169,0.14)] text-[#38d9a9]" : "bg-[rgba(59,130,246,0.15)] text-[#93c5fd]"
                              }`}>
                                {c.tipo}
                              </span>
                            </div>
                            <p className="text-sm text-[#e8ecf4] font-medium leading-snug line-clamp-2 mb-1.5">{c.objeto || "Objeto não disponível"}</p>
                            <div className="flex flex-wrap items-center gap-3 text-xs text-[#8a93a8]">
                              {c.valor > 0 && <span className="font-semibold text-[#38d9a9]">{fmtCurrency(c.valor)}</span>}
                              {c.modalidade && <span className="text-[#525b70]">{c.modalidade}</span>}
                              {c.numeroContrato && <span className="text-[#525b70]">Nº {c.numeroContrato}</span>}
                              {c.totalItens > 0 && <span className="flex items-center gap-1"><Boxes className="w-3 h-3" /> {c.totalItens} itens</span>}
                              {c.marcaPrincipal && <span className="flex items-center gap-1"><Tag className="w-3 h-3" /> {c.marcaPrincipal}</span>}
                              {c.vigenciaFim && <span><CalendarDays className="w-3 h-3 inline" /> Víg. até {fmtDate(c.vigenciaFim)}</span>}
                              {c.dataPublicacao && <span>Publicado {fmtDate(c.dataPublicacao)}</span>}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {c.itens.length > 0 && (
                              <button
                                onClick={(e) => { e.stopPropagation(); setExpandedId(isExpanded ? null : c.id); }}
                                className="p-1.5 rounded-lg hover:bg-[rgba(255,255,255,0.06)] text-[#525b70] hover:text-[#c3cad9]"
                              >
                                {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                      {isExpanded && c.itens.length > 0 && (
                        <div className="border-t border-[rgba(255,255,255,0.06)] bg-[#011d3a]/50 p-3">
                          <div className="space-y-2 max-h-[300px] overflow-y-auto">
                            {c.itens.map((item, idx) => (
                              <div key={idx} className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-lg p-2.5 text-xs">
                                <div className="flex items-start justify-between gap-2 mb-1">
                                  <p className="text-[#c3cad9] font-medium leading-snug flex-1">{item.descricao}</p>
                                  {item.situacao && (
                                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                      item.situacao === "Homologado" ? "bg-[rgba(56,217,169,0.14)] text-[#38d9a9]" :
                                      item.situacao === "Deserto" ? "bg-amber-100 text-[#fcd34d]" :
                                      item.situacao === "Fracassado" ? "bg-red-100 text-[#fca5a5]" :
                                      "bg-[rgba(255,255,255,0.06)] text-[#8a93a8]"
                                    }`}>{item.situacao}</span>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-[#8a93a8]">
                                  {item.marca && <span className="flex items-center gap-0.5"><Tag className="w-3 h-3" /> <strong className="text-[#8a93a8]">{item.marca}</strong></span>}
                                  {item.modelo && <span className="text-[#525b70]">Mod: {item.modelo}</span>}
                                  {item.quantidade && <span>{item.quantidade} {item.unidadeMedida ?? ""}</span>}
                                  {item.valorUnitario != null && <span className="text-[#525b70]">Unit: {fmtCurrency(item.valorUnitario)}</span>}
                                  {item.valorTotal != null && <span className="font-semibold text-[#38d9a9]">Total: {fmtCurrency(item.valorTotal)}</span>}
                                  {item.materialOuServico && <span className="text-[#525b70]">{item.materialOuServico}</span>}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                    );
                  })}
                </div>
              </div>
            )}

            {filtroTipo === "empenhos" && (
              <div className="max-w-5xl mx-auto">
                <h3 className="text-sm font-bold text-[#c3cad9] mb-3 flex items-center gap-2">
                  <Package className="w-4 h-4 text-[#fbbf24]" /> Empenhos
                  <span className="text-xs font-normal text-[#525b70] ml-auto">{empenhos.length} registros</span>
                </h3>
                <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                  {empenhos.map((e) => (
                    <div key={e.id} className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-2xl p-4 hover:shadow-md transition-all">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-[#8a93a8] mb-1">{e.ata?.proposal?.bid?.orgao || e.ata?.secretaria || "Órgão"}</p>
                          <p className="text-sm text-[#e8ecf4] font-medium leading-snug line-clamp-2 mb-1">{e.ata?.proposal?.bid?.title || e.ata?.proposal?.bid?.description || e.ata?.departamento || "Objeto não disponível"}</p>
                          <div className="flex items-center gap-3 text-xs text-[#8a93a8]">
                            {e.items.reduce((sum, i) => sum + (i.valorTotal || 0), 0) > 0 && <span className="font-semibold text-[#38d9a9]">{fmtCurrency(e.items.reduce((sum, i) => sum + (i.valorTotal || 0), 0))}</span>}
                            {e.data && <span>{fmtDate(e.data)}</span>}
                            {e.numero && <span className="text-[#525b70]">Nº {e.numero}</span>}
                            {e.status && <span className="capitalize">{e.status}</span>}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="max-w-2xl mx-auto text-center">
            <div className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-2xl p-8 shadow-sm mb-6">
              <div className="w-14 h-14 rounded-full bg-[rgba(59,130,246,0.10)] flex items-center justify-center mx-auto mb-4">
                <Sparkles className="w-7 h-7 text-[#60a5fa]" />
              </div>
              <h3 className="text-xl font-bold text-[#e8ecf4] mb-2">Seu histórico está vazio no PNCP</h3>
              <p className="text-sm text-[#8a93a8] mb-5">
                Não encontramos contratos antigos da sua empresa no PNCP. Mas não se preocupe: a partir de agora o LiciteAgora fica de olho em todas as novas licitações do seu segmento.
              </p>

              {setupData?.keywords && setupData.keywords.length > 0 && (
                <div className="mb-5">
                  <p className="text-xs text-[#8a93a8] mb-2">Segmento detectado pelo CNAE — já configuramos seu monitoramento:</p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {setupData.keywords.slice(0, 8).map((k, i) => (
                      <span key={i} className="text-xs font-semibold bg-[rgba(56,217,169,0.08)] text-[#38d9a9] px-2.5 py-1 rounded-full border border-[rgba(56,217,169,0.25)]">
                        {k}
                      </span>
                    ))}
                  </div>
                  {setupData?.cnaeDescricao && (
                    <p className="text-xs text-[#525b70] mt-2">CNAE: {setupData.cnae}</p>
                  )}
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                <Button onClick={nextStep} className="h-12 px-6 bg-[#f07a0a] hover:bg-[#d97706] text-white font-bold rounded-xl">
                  Ver editais abertos <ArrowUpRight className="w-4 h-4 ml-1" />
                </Button>
                <Button variant="outline" onClick={() => router.push("/atas")} className="h-12 px-6 rounded-xl border-[rgba(255,255,255,0.15)] text-[#c3cad9] font-semibold">
                  Ir para ATAs
                </Button>
              </div>
            </div>

            <div className="bg-gradient-to-br from-[rgba(245,158,11,0.10)] to-transparent border border-[rgba(245,158,11,0.30)] rounded-2xl p-6 text-left shadow-sm">
              <p className="text-sm font-bold text-[#c3cad9] mb-3">💡 Como funciona:</p>
              <ul className="text-sm text-[#8a93a8] space-y-2">
                <li className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 text-[#38d9a9] shrink-0 mt-0.5" /> Monitoramos o PNCP 24h por dia</li>
                <li className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 text-[#38d9a9] shrink-0 mt-0.5" /> Você recebe alertas de editais do seu segmento</li>
                <li className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 text-[#38d9a9] shrink-0 mt-0.5" /> A IA lê o edital e destaca documentos exigidos</li>
                <li className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 text-[#38d9a9] shrink-0 mt-0.5" /> O PCA mostra futuras licitações antes delas saírem</li>
              </ul>
            </div>
          </div>
        )}
      </StepLayout>
    );
  }

  // ── PASSO 3: CONFIGURAÇÃO DO RADAR — escolha do usuário ─────────────────────
  if (step === 3) {
    const sugestoes = (setupData?.keywords ?? []).filter((k) => !selKws.includes(k));

    function toggleKw(kw: string) {
      setSelKws((prev) => prev.includes(kw) ? prev.filter((k) => k !== kw) : [...prev, kw].slice(0, 8));
    }
    function addCustomKw() {
      const kw = kwInput.trim().slice(0, 120);
      if (kw.length < 2) return;
      if (!selKws.some((k) => k.toLowerCase() === kw.toLowerCase())) {
        setSelKws((prev) => [...prev, kw].slice(0, 8));
      }
      setKwInput("");
    }
    function toggleUf(uf: string) {
      setSelUfs((prev) => prev.includes(uf) ? prev.filter((u) => u !== uf) : [...prev, uf].slice(0, 6));
    }

    return (
      <StepLayout
        stepNum={3}
        busy={savingRadar}
        title="O que o radar deve monitorar?"
        subtitle="Detectamos estes termos no segmento da sua empresa. Confirme, ajuste e escolha onde vender — é isso que o radar vai varrer todos os dias."
      >
        <div className="max-w-3xl mx-auto space-y-4">
          {/* Palavras-chave */}
          <div className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-2xl p-5 sm:p-6 shadow-sm">
            <div className="flex items-center gap-2 mb-1">
              <Tag className="w-4 h-4 text-[#60a5fa]" />
              <h3 className="text-sm font-bold text-[#e8ecf4]">O que você vende?</h3>
            </div>
            <p className="text-[11px] text-[#8a93a8] mb-4">Toque para remover. Adicione termos que descrevem seu produto ou serviço.</p>

            <div className="flex flex-wrap gap-2 mb-4">
              {selKws.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => toggleKw(k)}
                  className="group flex items-center gap-1.5 text-xs font-semibold bg-[rgba(59,130,246,0.15)] text-[#93c5fd] border border-[rgba(59,130,246,0.35)] px-3 py-1.5 rounded-full hover:bg-[rgba(239,68,68,0.15)] hover:text-[#fca5a5] hover:border-[rgba(239,68,68,0.35)] transition-colors"
                >
                  {k}
                  <X className="w-3 h-3 opacity-50 group-hover:opacity-100" />
                </button>
              ))}
              {selKws.length === 0 && (
                <span className="text-xs text-[#525b70]">Nenhuma palavra-chave selecionada</span>
              )}
            </div>

            {sugestoes.length > 0 && (
              <div className="mb-4">
                <p className="text-[11px] text-[#525b70] mb-2">Outros termos do seu segmento:</p>
                <div className="flex flex-wrap gap-2">
                  {sugestoes.map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => toggleKw(k)}
                      className="flex items-center gap-1.5 text-xs font-medium text-[#8a93a8] border border-dashed border-[rgba(255,255,255,0.15)] px-3 py-1.5 rounded-full hover:text-[#93c5fd] hover:border-[rgba(59,130,246,0.35)] transition-colors"
                    >
                      <Plus className="w-3 h-3" /> {k}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={kwInput}
                onChange={(e) => setKwInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustomKw(); } }}
                placeholder="Adicionar termo — ex.: luva cirúrgica, pavimentação"
                className="flex-1 h-10 px-3 rounded-xl bg-[#011d3a] border border-[rgba(255,255,255,0.10)] text-sm text-[#e8ecf4] placeholder:text-[#525b70] focus:outline-none focus:border-[rgba(59,130,246,0.5)]"
              />
              <Button
                type="button"
                variant="outline"
                onClick={addCustomKw}
                disabled={kwInput.trim().length < 2}
                className="h-10 px-4 rounded-xl border-[rgba(255,255,255,0.15)] text-[#c3cad9]"
              >
                <Plus className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {/* Território */}
          <div className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-2xl p-5 sm:p-6 shadow-sm">
            <div className="flex items-center gap-2 mb-1">
              <MapPin className="w-4 h-4 text-[#38d9a9]" />
              <h3 className="text-sm font-bold text-[#e8ecf4]">Onde você quer vender?</h3>
            </div>
            <p className="text-[11px] text-[#8a93a8] mb-4">
              {selUfs.length === 0
                ? "Monitorando todo o Brasil — toque nos estados para focar."
                : `${selUfs.length} ${selUfs.length === 1 ? "estado selecionado" : "estados selecionados"} — desmarque todos para monitorar o Brasil inteiro.`}
            </p>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelUfs([])}
                className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-colors ${
                  selUfs.length === 0
                    ? "bg-[#38d9a9] text-[#02264b]"
                    : "bg-[#011d3a] text-[#8a93a8] border border-[rgba(255,255,255,0.10)] hover:text-[#e8ecf4]"
                }`}
              >
                Todo o Brasil
              </button>
              {BR_UFS.map((uf) => (
                <button
                  key={uf}
                  type="button"
                  onClick={() => toggleUf(uf)}
                  className={`text-xs font-bold px-2.5 py-1.5 rounded-lg min-w-[2.75rem] transition-colors ${
                    selUfs.includes(uf)
                      ? "bg-[#38d9a9] text-[#02264b]"
                      : "bg-[#011d3a] text-[#8a93a8] border border-[rgba(255,255,255,0.10)] hover:text-[#e8ecf4]"
                  }`}
                >
                  {uf}
                </button>
              ))}
            </div>

            {/* Cidade — só quando 1 UF selecionada */}
            {selUfs.length === 1 && (
              <div className="mt-4 pt-4 border-t border-[rgba(255,255,255,0.06)]">
                <label className="text-[11px] text-[#8a93a8] block mb-1.5">
                  Restringir a uma cidade de {selUfs[0]}? <span className="text-[#525b70]">(opcional)</span>
                </label>
                <input
                  type="text"
                  value={cidadeSel}
                  onChange={(e) => setCidadeSel(e.target.value)}
                  list="welcome-cidades"
                  placeholder="Todas as cidades do estado"
                  className="w-full sm:w-72 h-10 px-3 rounded-xl bg-[#011d3a] border border-[rgba(255,255,255,0.10)] text-sm text-[#e8ecf4] placeholder:text-[#525b70] focus:outline-none focus:border-[rgba(56,217,169,0.5)]"
                />
                <datalist id="welcome-cidades">
                  {cidadeOpts.map((c) => <option key={c} value={c} />)}
                </datalist>
              </div>
            )}
          </div>

          {radarError && (
            <div className="bg-[rgba(239,68,68,0.10)] border border-[rgba(239,68,68,0.30)] rounded-xl px-4 py-3 text-sm text-[#fca5a5]">
              {radarError}
            </div>
          )}

          <p className="text-center text-[11px] text-[#525b70]">
            Você pode ajustar isso depois em Alertas → Palavras-chave.
          </p>
        </div>
      </StepLayout>
    );
  }

  // ── PASSO 3: EDITAIS COM PERFIL DO USUÁRIO ─────────────────────────────────
  if (step === 4) {
    return (
      <StepLayout
        stepNum={4}
        title="Editais abertos para o seu perfil"
        subtitle="Essas licitações estão abertas agora no PNCP e combinam com o radar que você configurou."
      >
        <div className="max-w-4xl mx-auto">
          {selKws.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2 mb-5">
              <span className="text-xs text-[#8a93a8]">Seu radar:</span>
              {selKws.slice(0, 5).map((k, i) => (
                <span key={i} className="text-xs font-semibold bg-[rgba(59,130,246,0.10)] text-[#93c5fd] px-2 py-1 rounded-full">{k}</span>
              ))}
              {selUfs.length > 0 && (
                <span className="text-xs font-semibold bg-[rgba(56,217,169,0.12)] text-[#38d9a9] px-2 py-1 rounded-full">
                  {selUfs.join(" · ")}
                </span>
              )}
            </div>
          )}

          {loadingEditais ? (
            <div className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-2xl p-10 flex items-center justify-center gap-3 shadow-sm">
              <Loader2 className="w-5 h-5 text-[#60a5fa] animate-spin" />
              <span className="text-sm text-[#8a93a8]">Buscando editais abertos no PNCP...</span>
            </div>
          ) : editais.length > 0 ? (
            <div className="grid sm:grid-cols-2 gap-4">
              {editais.map((r, i) => (
                <div key={i} className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-2xl p-4 hover:shadow-md hover:border-[rgba(59,130,246,0.35)] transition-all duration-200">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1.5">
                        <Building2 className="w-3.5 h-3.5 text-[#525b70] shrink-0" />
                        <p className="text-xs font-medium text-[#8a93a8] truncate min-w-0">{r.orgao}{r.uf && <span className="text-[#525b70]"> · {r.uf}</span>}</p>
                        {r.dataEncerramento && (
                          <span className="text-[10px] font-bold text-[#f07a0a] bg-[rgba(240,122,10,0.12)] px-2 py-0.5 rounded-full ml-auto shrink-0">
                            Prazo {fmtDate(r.dataEncerramento)}
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-[#e8ecf4] font-medium leading-snug line-clamp-2 mb-2">{r.objeto}</p>
                      <div className="flex items-center gap-3 text-xs text-[#8a93a8]">
                        {r.valorEstimado && <span className="font-semibold text-[#38d9a9]">{fmtCurrency(r.valorEstimado)}</span>}
                        {r.modalidade && <span className="text-[#525b70]">{r.modalidade}</span>}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : editaisStatus === "timeout" ? (
            <div className="bg-[rgba(245,158,11,0.10)] border border-[rgba(245,158,11,0.30)] rounded-2xl p-10 text-center shadow-sm">
              <Clock className="w-8 h-8 text-[#fbbf24] mx-auto mb-3" />
              <p className="text-[#c3cad9] font-medium text-sm">A busca no PNCP demorou mais do que o esperado.</p>
              <p className="text-[#8a93a8] text-xs mt-1 mb-4">Já configuramos seu perfil com as palavras-chave do seu segmento. Continuaremos buscando em segundo plano e enviaremos um alerta assim que aparecer um edital compatível.</p>
              <Button
                variant="outline"
                className="h-10 px-4 rounded-xl border-[rgba(245,158,11,0.45)] text-[#fcd34d] hover:bg-[rgba(245,158,11,0.18)]"
                onClick={() => fetchEditais(
                  selKws.length ? selKws : (setupData?.keywords ?? []),
                  radarConfigured
                    ? (selUfs.length ? `&uf=${encodeURIComponent(selUfs.join(","))}` : "&uf=*")
                    : (setupData?.uf ? `&uf=${encodeURIComponent(setupData.uf)}` : ""),
                )}
              >
                Tentar novamente
              </Button>
            </div>
          ) : editaisStatus === "error" ? (
            <div className="bg-[rgba(239,68,68,0.10)] border border-[rgba(239,68,68,0.30)] rounded-2xl p-10 text-center shadow-sm">
              <AlertCircle className="w-8 h-8 text-[#f87171] mx-auto mb-3" />
              <p className="text-[#c3cad9] font-medium text-sm">Não foi possível consultar o PNCP agora.</p>
              <p className="text-[#8a93a8] text-xs mt-1 mb-4">Seu perfil já está configurado — continuaremos monitorando e avisaremos quando houver editais do seu segmento.</p>
              <Button
                variant="outline"
                className="h-10 px-4 rounded-xl border-[rgba(239,68,68,0.45)] text-[#fca5a5] hover:bg-[rgba(239,68,68,0.18)]"
                onClick={() => fetchEditais(
                  selKws.length ? selKws : (setupData?.keywords ?? []),
                  radarConfigured
                    ? (selUfs.length ? `&uf=${encodeURIComponent(selUfs.join(","))}` : "&uf=*")
                    : (setupData?.uf ? `&uf=${encodeURIComponent(setupData.uf)}` : ""),
                )}
              >
                Tentar novamente
              </Button>
            </div>
          ) : (
            <div className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-2xl p-10 text-center shadow-sm">
              <Bell className="w-8 h-8 text-[#525b70] mx-auto mb-3" />
              <p className="text-[#c3cad9] font-medium text-sm">Nenhum edital aberto encontrado no momento.</p>
              <p className="text-[#525b70] text-xs mt-1">Assine para receber alertas assim que novos editais do seu segmento forem publicados.</p>
            </div>
          )}
        </div>
      </StepLayout>
    );
  }

  // ── PASSO 4: PCA COM PERFIL DO USUÁRIO ───────────────────────────────────────
  if (step === 5) return (
    <StepLayout
      stepNum={5}
      title="Futuras licitações mapeadas para você"
      subtitle="O PCA (Plano de Contratações Anuais) mostra intenções de compra dos órgãos antes mesmo da licitação sair."
    >
      <div className="max-w-4xl mx-auto">
        {selKws.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-2 mb-5">
            <span className="text-xs text-[#8a93a8]">Filtros de perfil:</span>
            {selKws.slice(0, 5).map((k, i) => (
              <span key={i} className="text-xs font-semibold bg-[rgba(168,85,247,0.12)] text-[#c4b5fd] px-2 py-1 rounded-full">{k}</span>
            ))}
          </div>
        )}

        {loadingPca ? (
          <div className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-2xl p-10 flex items-center justify-center gap-3 shadow-sm">
            <Loader2 className="w-5 h-5 text-[#60a5fa] animate-spin" />
            <span className="text-sm text-[#8a93a8]">Analisando Planos de Contratações Anuais...</span>
          </div>
        ) : pcaMatches.length > 0 ? (
          <div className="grid sm:grid-cols-2 gap-4">
            {pcaMatches.map((m) => (
              <div key={m.id} className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-2xl p-4 hover:shadow-md hover:border-[rgba(168,85,247,0.35)] transition-all duration-200">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1.5">
                      <Landmark className="w-3.5 h-3.5 text-[#a78bfa] shrink-0" />
                      <p className="text-xs font-medium text-[#8a93a8] truncate min-w-0">{m.orgaoNome}</p>
                      {m.matchedKeyword && (
                        <span className="text-[10px] font-bold text-[#a78bfa] bg-[rgba(168,85,247,0.12)] px-2 py-0.5 rounded-full shrink-0">{m.matchedKeyword}</span>
                      )}
                    </div>
                    <p className="text-sm text-[#e8ecf4] font-medium leading-snug line-clamp-2 mb-2">{m.descricao}</p>
                    <div className="flex items-center gap-3 text-xs text-[#8a93a8]">
                      {m.valorTotal != null && m.valorTotal > 0 && <span className="font-semibold text-[#38d9a9]">{fmtCurrency(m.valorTotal)}</span>}
                      {m.categoriaItem && <span className="text-[#525b70]">{m.categoriaItem}</span>}
                      {m.dataDesejada && <span className="text-[#a78bfa]"><CalendarDays className="w-3 h-3 inline" /> {fmtDate(m.dataDesejada)}</span>}
                    </div>
                  </div>
                  </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-2xl p-10 text-center shadow-sm">
            <Landmark className="w-8 h-8 text-[#525b70] mx-auto mb-3" />
            <p className="text-[#c3cad9] font-medium text-sm">Ainda não há intenções de compra publicadas pelos órgãos onde você atua.</p>
            <p className="text-[#525b70] text-xs mt-1">Monitoramos o PCA (Plano de Contratações Anuais) diariamente e enviaremos um alerta assim que um órgão publicar uma intenção de compra compatível com seu segmento.</p>
          </div>
        )}

        {/* CTA FINAL — secundário: o trial já está ativo, "Começar a usar" é
            o CTA primário no rodapé. Quem quiser garantir sem interrupção
            pode assinar já — mas a promessa do convite era "7 dias grátis". */}
        <div className="mt-8 border border-[rgba(255,255,255,0.12)] rounded-2xl p-5 text-center">
          <p className="text-sm font-bold text-[#e8ecf4] mb-1">Seu teste de 7 dias já está ativo — tudo liberado.</p>
          <p className="text-xs text-[#8a93a8] mb-3">
            Quer garantir o monitoramento sem interrupção? {planoLabel} — <strong className="text-[#e8ecf4]">R$ {preco}/mês</strong>
            {" "}· menos que 1 taxa de sucesso da Bolsa de Licitações (R$ 600/contrato)
          </p>
          <div className="flex items-center justify-center gap-2 text-xs">
            <button
              className="px-4 h-9 rounded-lg bg-[rgba(255,255,255,0.08)] hover:bg-[rgba(255,255,255,0.14)] text-[#c3cad9] font-semibold transition-colors disabled:opacity-50"
              onClick={() => handleCheckout("PIX")}
              disabled={checkoutLoading}
            >
              {checkoutLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Assinar com Pix"}
            </button>
            <button
              className="px-4 h-9 rounded-lg bg-[rgba(255,255,255,0.08)] hover:bg-[rgba(255,255,255,0.14)] text-[#c3cad9] font-semibold transition-colors disabled:opacity-50"
              onClick={() => handleCheckout("CREDIT_CARD")}
              disabled={checkoutLoading}
            >
              {checkoutLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Assinar com cartão"}
            </button>
          </div>
          <p className="text-[11px] text-[#525b70] mt-3">Cancele quando quiser · Sem fidelidade · Ou explore grátis por 7 dias ↓</p>
        </div>
      </div>
    </StepLayout>
  );

  // ── PASSO 2: WHATSAPP — canal de alerta, obrigatório e cedo ─────────────────
  // Vem antes das previews: quem abandonava o wizard no passo 3/4 ficava
  // sem canal de contato e o Gabriel nunca alcançava. Só celular com 9º
  // dígito (isMobileBR) — fixo não tem WhatsApp.
  if (step === 2) {
    const jaTinha = whatsDigits.length >= 10;
    return (
      <StepLayout
        stepNum={2}
        busy={savingWhats}
        title="Pra onde mandamos seus alertas?"
        subtitle="Quando um edital do seu segmento abrir, avisamos no seu WhatsApp. Confirme o celular — fixo não recebe."
      >
        <div className="max-w-md mx-auto">
          <div className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-2xl p-6 shadow-sm">
            <div className="flex items-center gap-2 mb-4">
              <div className="w-9 h-9 rounded-xl bg-[rgba(56,217,169,0.14)] flex items-center justify-center">
                <Phone className="w-4 h-4 text-[#38d9a9]" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#e8ecf4]">Seu WhatsApp</h3>
                <p className="text-[11px] text-[#8a93a8]">{jaTinha ? "Vimos esse número no seu cadastro — confirme ou corrija." : "Onde avisamos quando um edital do seu perfil abrir."}</p>
              </div>
            </div>

            {whatsError && (
              <div className="rounded-lg border border-[rgba(239,68,68,0.30)] bg-[rgba(239,68,68,0.10)] px-4 py-3 text-sm text-[#f87171] mb-4">
                {whatsError}
              </div>
            )}

            <input
              type="tel"
              inputMode="numeric"
              autoFocus
              value={whatsNumber}
              onChange={(e) => setWhatsNumber(formatWhatsapp(e.target.value))}
              placeholder="(00) 00000-0000"
              className="w-full h-12 border border-[rgba(255,255,255,0.15)] rounded-xl focus:border-[#f07a0a] focus-visible:ring-1 focus-visible:ring-[#f07a0a] bg-[#011d3a] text-[#e8ecf4] px-4 text-center text-lg tracking-wider"
            />
            {whatsDigits.length > 0 && !whatsValido && (
              <p className="text-[11px] text-[#fbbf24] mt-2">
                {whatsDigits.length === 10
                  ? "Esse número parece fixo — informe um celular (ex.: (11) 98765-4321)."
                  : "Digite o celular com DDD + 9 + número."}
              </p>
            )}
            <p className="text-[11px] text-[#525b70] mt-3 text-center">
              Usamos só pra te avisar de edital e falar com você — nunca spam.
            </p>
          </div>
        </div>
      </StepLayout>
    );
  }

  // ── PASSO 6: DEFINIR SENHA (fluxo passwordless) ──────────────────────────────
  if (step === 6) {
    const strength = passwordStrength(passwordForm.password);
    const strengthLabels = ["", "Fraca", "Razoável", "Boa", "Forte"];
    const strengthColors = ["bg-[rgba(255,255,255,0.10)]", "bg-[#f87171]", "bg-[#fbbf24]", "bg-[#60a5fa]", "bg-[#38d9a9]"];

    return (
      <div className="min-h-screen bg-[#033872]">
        <header className="border-b border-[rgba(255,255,255,0.08)] bg-[#02264b]/80 backdrop-blur-sm sticky top-0 z-50">
          <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">
            <Image src="/logo_oficial.png" alt="LiciteAgora" width={140} height={47} className="h-8 w-auto object-contain" priority unoptimized />
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className={`flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold ${
                  n === 6 ? "bg-[#f07a0a] text-white" : n < 6 ? "bg-[#38d9a9] text-white" : "bg-[rgba(255,255,255,0.10)] text-[#8a93a8]"
                }`}>
                  {n < 6 ? <CheckCircle2 className="w-3.5 h-3.5" /> : n}
                </div>
              ))}
            </div>
          </div>
        </header>

        <main className="max-w-md mx-auto px-4 py-10 sm:py-16">
          <div className="text-center mb-8">
            <div className="w-14 h-14 rounded-2xl bg-[rgba(59,130,246,0.15)] flex items-center justify-center mx-auto mb-4">
              <Zap className="w-7 h-7 text-[#60a5fa]" />
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-[#e8ecf4] leading-tight">
              {passwordSaved ? "Senha definida!" : "Defina sua senha para acessar"}
            </h1>
            <p className="text-sm text-[#8a93a8] mt-2">
              {passwordSaved
                ? "Sua conta está protegida. Você já pode acessar a plataforma quando quiser."
                : "Sua conta está pronta. Defina uma senha para acessar depois sem precisar do email."}
            </p>
          </div>

          {passwordSaved ? (
            <div className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-2xl p-6 shadow-sm text-center">
              <CheckCircle2 className="w-12 h-12 text-[#38d9a9] mx-auto mb-3" />
              <p className="text-sm text-[#8a93a8] mb-4">Tudo pronto. Bem-vindo ao LiciteAgora!</p>
              <Button
                onClick={() => { trackActivity("onboarding:completed", {}); router.push("/"); }}
                className="h-12 px-8 bg-[#f07a0a] hover:bg-[#d97706] text-white font-bold rounded-xl w-full"
              >
                Começar a usar <ArrowRight className="w-4 h-4 ml-1" />
              </Button>
            </div>
          ) : (
            <div className="bg-[#02264b] border border-[rgba(255,255,255,0.08)] rounded-2xl p-6 shadow-sm">
              {passwordError && (
                <div className="rounded-lg border border-[rgba(239,68,68,0.30)] bg-[rgba(239,68,68,0.10)] px-4 py-3 text-sm text-[#f87171] mb-4">
                  {passwordError}
                </div>
              )}

              <label className="block text-sm font-medium text-[#c3cad9] mb-1.5">Senha</label>
              <div className="relative">
                <input
                  type={passwordForm.show ? "text" : "password"}
                  value={passwordForm.password}
                  onChange={(e) => setPasswordForm(prev => ({ ...prev, password: e.target.value }))}
                  placeholder="Mínimo 8 caracteres"
                  minLength={8}
                  className="w-full h-12 border border-[rgba(255,255,255,0.15)] rounded-xl focus:border-[#f07a0a] focus-visible:ring-1 focus-visible:ring-[#f07a0a] bg-[#011d3a] text-[#e8ecf4] pr-10"
                />
                <button
                  type="button"
                  onClick={() => setPasswordForm(prev => ({ ...prev, show: !prev.show }))}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#525b70] hover:text-[#8a93a8]"
                  tabIndex={-1}
                >
                  {passwordForm.show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {/* Indicador de força */}
              {passwordForm.password.length > 0 && (
                <div className="mt-2">
                  <div className="flex gap-1 h-1.5">
                    {[0, 1, 2, 3].map(i => (
                      <div
                        key={i}
                        className={`flex-1 rounded-full transition-colors duration-300 ${i < strength ? strengthColors[strength] : "bg-[rgba(255,255,255,0.10)]"}`}
                      />
                    ))}
                  </div>
                  <p className="text-xs text-[#8a93a8] mt-1">
                    {strength > 0 && strengthLabels[strength]}
                  </p>
                </div>
              )}

              <Button
                onClick={handleSetPassword}
                disabled={passwordSaving || passwordForm.password.length < 8}
                className="w-full h-12 mt-4 bg-[#f07a0a] hover:bg-[#d97706] text-white font-bold rounded-xl disabled:opacity-50"
              >
                {passwordSaving ? (
                  <><Loader2 className="w-4 h-4 animate-spin mr-2" /> Salvando...</>
                ) : (
                  <>Definir senha e continuar <ArrowRight className="w-4 h-4 ml-1" /></>
                )}
              </Button>

              <p className="text-xs text-[#525b70] text-center mt-3">
                Sem senha você só volta pelo link do e-mail — leva 10 segundos agora.
              </p>
              <button
                onClick={() => {
                  trackActivity("onboarding:password_skipped", {});
                  trackActivity("onboarding:completed", {});
                  router.push("/");
                }}
                className="w-full text-sm text-[#8a93a8] hover:text-[#c3cad9] mt-2"
              >
                Pular por agora
              </button>
            </div>
          )}
        </main>
      </div>
    );
  }

  return null;
}

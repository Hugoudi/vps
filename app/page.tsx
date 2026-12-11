"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import LandingOfficialPage from "./landing/page";
import { useQuery } from "@tanstack/react-query";
import type { Report } from "@/lib/bi/schemas";
import { getReports, getSchema } from "@/lib/bi/api";
import { differenceInDays, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import { trackDashboardFirstView } from "@/lib/funnel-tracking";
import { PinnedReportCard } from "@/components/bi/PinnedReportCard";
import { DashboardStats } from "@/components/dashboard-stats";
import { PageHeader } from "@/components/ui/page-header";
import { ArrowRight, ShieldCheck } from "lucide-react";

import OnboardingChecklist from "@/components/onboarding-checklist";

type UserPermissions = {
  role?: string;
  canViewHomePinnedReports?: boolean;
  canViewBids?: boolean;
  canViewAtas?: boolean;
  canViewProposals?: boolean;
  canViewCommitments?: boolean;
  canViewHomeBids?: boolean;
  canViewHomeAtas?: boolean;
  canViewHomeProposals?: boolean;
  canViewHomeCommitments?: boolean;
  canViewHomeExpiredAtas?: boolean;
  canViewHomeExpiringSoonAtas?: boolean;
  canAccessConfig?: boolean;
};

type RadarStats = {
  novosHoje: number;
  naoLidas: number;
  abertas: number;
  fecham48h: number;
  valorAberto: number;
  keywordsAtivas: number;
  semFiltroUf: number;
  orgUf: string | null;
  onboardingNovos: number;
};

// Hero do radar: o pulso diário do produto — só números reais do banco.
// É o primeiro card da home porque responde "por que abrir isso hoje?".
function RadarHeroCard() {
  const [stats, setStats] = useState<RadarStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [focusBusy, setFocusBusy] = useState(false);
  const [focusDone, setFocusDone] = useState(false);
  const [dismissed, setDismissed] = useState(
    () => typeof window !== "undefined" && localStorage.getItem("radar-focus-dismissed") === "1"
  );

  const loadStats = () => {
    fetch("/api/pncp-notifications/stats")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setStats(d))
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => { loadStats(); }, []);

  async function focusOnUf(uf: string) {
    setFocusBusy(true);
    try {
      const r = await fetch("/api/pncp-keywords/focus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uf }),
      });
      if (r.ok) { setFocusDone(true); loadStats(); }
    } catch { /* silencia — banner some no refetch */ }
    finally { setFocusBusy(false); }
  }

  function dismissFocus() {
    localStorage.setItem("radar-focus-dismissed", "1");
    setDismissed(true);
  }

  if (loading) {
    return <div className="h-28 rounded-xl mb-4 animate-pulse" style={{ background: "#0b2d55" }} />;
  }
  if (!stats) return null;

  const fmtBRL = (v: number) =>
    new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", notation: "compact", maximumFractionDigits: 1 }).format(v);

  // Radar não configurado: converte a seção em CTA de setup, não em zeros.
  if (stats.keywordsAtivas === 0) {
    return (
      <Link href="/alerts">
        <div className="rounded-xl px-5 py-5 mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 cursor-pointer hover:brightness-110 transition"
          style={{ background: "linear-gradient(135deg,#033872 0%,#0b2d55 100%)" }}>
          <div>
            <p className="font-bold text-white text-base">Seu radar ainda não está configurado</p>
            <p className="text-xs text-blue-200 mt-1">Escolha as palavras-chave e o radar começa a caçar licitações pra você.</p>
          </div>
          <Button size="sm" style={{ background: "#f07a0a", color: "#fff" }}>Configurar radar</Button>
        </div>
      </Link>
    );
  }

  // Radar ruidoso: muitas abertas + keywords varrendo o Brasil todo.
  // Oferece foco geográfico em 1 clique — relevância > volume.
  const noisy = !focusDone && !dismissed && stats.semFiltroUf > 0 && stats.abertas >= 500;

  return (
    <>
    <Link href="/alerts" className="block mb-4 group">
      <div className="rounded-xl px-5 py-5 transition group-hover:brightness-110"
        style={{ background: "linear-gradient(135deg,#033872 0%,#0b2d55 100%)" }}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-300 mb-1.5">
              Seu radar · {stats.keywordsAtivas} {stats.keywordsAtivas === 1 ? "palavra-chave" : "palavras-chave"} monitoradas
            </p>
            {stats.onboardingNovos > 0 ? (
              // Aha do primeiro acesso: o radar já trabalhou antes do usuário
              // voltar — nomear isso transforma "linhas no feed" em valor.
              <p className="text-white text-lg sm:text-xl font-black leading-tight">
                Encontramos {stats.onboardingNovos} oportunidade{stats.onboardingNovos > 1 ? "s" : ""} quando você criou sua conta
                {stats.valorAberto > 0 && <span className="text-emerald-300"> · {fmtBRL(stats.valorAberto)} em disputa</span>}
              </p>
            ) : stats.novosHoje > 0 || stats.abertas > 0 ? (
              <p className="text-white text-lg sm:text-xl font-black leading-tight">
                {stats.novosHoje > 0 && <>{stats.novosHoje} novo{stats.novosHoje > 1 ? "s" : ""} hoje</>}
                {stats.novosHoje > 0 && stats.valorAberto > 0 && " · "}
                {stats.valorAberto > 0 && <span className="text-emerald-300">{fmtBRL(stats.valorAberto)} em disputa</span>}
              </p>
            ) : (
              <p className="text-white text-lg font-bold leading-tight">Radar ativo — sem novidades por enquanto</p>
            )}
            <p className="text-xs text-blue-200 mt-1.5">
              {stats.fecham48h > 0 && (
                <span className="text-amber-300 font-semibold">⏰ {stats.fecham48h} fecha{stats.fecham48h > 1 ? "m" : ""} em 48h · </span>
              )}
              {stats.naoLidas > 0
                ? `${stats.naoLidas} não lida${stats.naoLidas > 1 ? "s" : ""} de ${stats.abertas} aberta${stats.abertas > 1 ? "s" : ""}`
                : `${stats.abertas} oportunidade${stats.abertas !== 1 ? "s" : ""} em aberto`}
            </p>
          </div>
          <div className="shrink-0">
            <Button size="sm" style={{ background: "#f07a0a", color: "#fff" }}>
              Ver oportunidades <ArrowRight className="w-3.5 h-3.5 ml-1" />
            </Button>
          </div>
        </div>
      </div>
    </Link>

    {noisy && stats.orgUf && (
      <div className="rounded-xl border border-amber-300 bg-amber-50 px-5 py-4 mb-4 -mt-2">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <p className="font-semibold text-sm text-amber-800">
              Seu radar cobre o Brasil inteiro — {stats.abertas.toLocaleString("pt-BR")} resultados acumulados
            </p>
            <p className="text-xs text-amber-700 mt-0.5">
              Volume demais vira ruído. Foque no seu estado e o radar mostra só o que você realmente disputa.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              disabled={focusBusy}
              onClick={(e) => { e.preventDefault(); focusOnUf(stats.orgUf!); }}
              style={{ background: "#d97706", color: "#fff" }}
            >
              {focusBusy ? "Focando…" : `Focar em ${stats.orgUf}`}
            </Button>
            <button
              onClick={(e) => { e.preventDefault(); dismissFocus(); }}
              className="text-xs text-amber-700 underline hover:text-amber-900"
            >
              Manter Brasil todo
            </button>
          </div>
        </div>
      </div>
    )}
    {focusDone && (
      <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-5 py-3 mb-4 -mt-2">
        <p className="text-sm font-medium text-emerald-800">
          Radar focado em {stats.orgUf} — os próximos alertas chegam só do seu estado.
        </p>
      </div>
    )}
    </>
  );
}

// Componente que mostra o contrato do órgão que trouxe o usuário (Aha Moment)
function OnboardingContractBanner({ userPermissions }: { userPermissions: UserPermissions | null }) {
  const [orgData, setOrgData] = useState<{ onboardingOrgao: string | null; onboardingUf: string | null } | null>(null);
  const [contract, setContract] = useState<any>(null);
  const [keywords, setKeywords] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userPermissions) return;
    
    // Busca dados da organização (onboardingOrgao/onboardingUf) + keywords
    Promise.all([
      fetch("/api/auth/me").then(r => r.json()),
      fetch("/api/pncp-keywords").then(r => r.ok ? r.json() : []),
    ])
      .then(([meData, kwData]) => {
        setOrgData(meData.organization || null);
        setKeywords(kwData?.map((k: any) => k.keyword) || []);
        
        // Se tem orgao de onboarding, busca contratos daquele órgão
        if (meData.organization?.onboardingOrgao) {
          return fetch(`/api/pncp-contratos?orgao=${encodeURIComponent(meData.organization.onboardingOrgao)}&limit=1`);
        }
        return null;
      })
      .then(r => r?.ok ? r.json() : null)
      .then(contracts => {
        if (contracts?.data?.[0]) {
          setContract(contracts.data[0]);
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [userPermissions]);

  const diasRestantes = contract?.dataVigenciaFim
    ? differenceInDays(parseISO(contract.dataVigenciaFim), new Date())
    : null;

  // Track: primeiro acesso ao dashboard com dados de onboarding (conversão!)
  const trackedRef = useRef(false);
  useEffect(() => {
    if (trackedRef.current || !orgData?.onboardingOrgao) return;
    trackedRef.current = true;
    trackDashboardFirstView({
      orgao: orgData.onboardingOrgao ?? undefined,
      uf: orgData.onboardingUf ?? undefined,
      valor: contract?.valorGlobal ?? undefined,
      diasRestantes: diasRestantes ?? undefined,
    });
  }, [orgData, contract, diasRestantes]);

  if (loading || !orgData?.onboardingOrgao) return null;

  return (
    <div className="rounded-xl border px-5 py-4 mb-4" style={{ background: "linear-gradient(135deg, #dbeafe 0%, #bfdbfe 100%)", borderColor: "#3b82f6" }}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-blue-500 flex items-center justify-center shrink-0">
            <span className="text-white text-xl">🏆</span>
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-sm text-blue-900">
              Seu contrato em {orgData.onboardingOrgao}
            </p>
            <p className="text-xs text-blue-700 mt-0.5">
              {diasRestantes !== null && diasRestantes > 0 ? (
                <>
                  <span className="font-bold">{diasRestantes} dias</span> restantes de vigência
                  {contract?.valorGlobal && <> · Valor: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(contract.valorGlobal)}</>}
                </>
              ) : contract ? (
                <>Contrato em {orgData.onboardingOrgao} · Acompanhe novas oportunidades</>
              ) : (
                <>Monitorando {orgData.onboardingOrgao} para novas licitações</>
              )}
            </p>
            {keywords.length > 0 && (
              <p className="text-[10px] text-blue-600 mt-1 font-medium">
                🔍 Monitorando: {keywords.slice(0, 3).join(", ")}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {contract?.numeroControlePNCP && (
            <Link href={`/homologacao/${contract.cnpjOrgao?.replace(/\D/g, '') || '00000000000000'}/${contract.numeroControlePNCP?.match(/\/(\d{4})$/)?.[1] || '2026'}/${contract.numeroControlePNCP?.match(/-\d+-(\d+)\//)?.[1] || '1'}`}>
              <Button size="sm" variant="outline" className="border-blue-400 text-blue-700 hover:bg-blue-50">
                Ver contrato
              </Button>
            </Link>
          )}
          <Link href={keywords.length > 0 ? "/alerts" : `/licitantes?orgao=${encodeURIComponent(orgData.onboardingOrgao)}`}>
            <Button size="sm" style={{ background: "#1a73e8", color: "#fff" }}>
              {keywords.length > 0 ? "Ver oportunidades do nicho" : `Acompanhar ${orgData.onboardingOrgao}`}
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  const [userPermissions, setUserPermissions] = useState<UserPermissions | null>(null);
  const [loading, setLoading] = useState(true);
  const [certidoesAlert, setCertidoesAlert] = useState<{ vencidas: number; vencendo: number } | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => res.json())
      .then((data) => {
        setUserPermissions(data.user);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!userPermissions?.canViewBids) return;
    fetch("/api/certidoes")
      .then((r) => r.ok ? r.json() : [])
      .then((list: Array<{ status: string }>) => {
        setCertidoesAlert({
          vencidas: list.filter((c) => c.status === "VENCIDA").length,
          vencendo: list.filter((c) => c.status === "VENCENDO").length,
        });
      })
      .catch(() => {});
  }, [userPermissions]);

  const reportsQuery = useQuery<Report[]>({
    queryKey: ["reports"],
    queryFn: getReports,
    enabled: !loading && !!userPermissions,
  });

  const schemaQuery = useQuery({
    queryKey: ["bi-schema"],
    queryFn: getSchema,
    enabled: !loading && !!userPermissions,
  });

  // Mostrar landing page para visitantes não autenticados
  if (!loading && !userPermissions) {
    return <LandingOfficialPage />;
  }

  // Enquanto verifica autenticação, mostra a landing (evita flash de tela em branco)
  if (loading) {
    return <LandingOfficialPage />;
  }

  const canViewPinned = userPermissions?.canViewHomePinnedReports !== false;
  const pinnedReports = canViewPinned ? (reportsQuery.data || []).filter((report) => report.isPinned) : [];

  return (
    <>
      <PageHeader
        title="Resumo"
        subtitle="Visão geral dos processos"
        breadcrumbs={[{ label: "Início" }]}
        actions={
          userPermissions?.canAccessConfig ? (
            <Link href="/config/relatorios">
              <Button size="sm">✨ BI Studio</Button>
            </Link>
          ) : undefined
        }
      />

      {/* Hero do radar — o pulso diário: novos hoje, valor em disputa, prazos */}
      {userPermissions?.canViewBids && <RadarHeroCard />}

      {/* Dashboard Stats */}
      <div>
        <DashboardStats permissions={userPermissions} />
      </div>

      {/* Widget — Certidões com alerta */}
      {/* Banner de Aha Moment - Contrato do órgão que trouxe o usuário */}
      <OnboardingContractBanner userPermissions={userPermissions} />

      {userPermissions?.canViewBids && ((certidoesAlert?.vencidas ?? 0) > 0 || (certidoesAlert?.vencendo ?? 0) > 0) && (
        <Link href="/certidoes">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-5 py-4 hover:shadow transition-shadow cursor-pointer"
            style={{
              background: (certidoesAlert?.vencidas ?? 0) > 0 ? "#fff5f5" : "#fffbeb",
              borderColor: (certidoesAlert?.vencidas ?? 0) > 0 ? "#fca5a5" : "#fde68a",
            }}>
            <div className="flex items-center gap-3 min-w-0">
              <ShieldCheck className={`w-5 h-5 shrink-0 ${(certidoesAlert?.vencidas ?? 0) > 0 ? "text-red-500" : "text-amber-500"}`} />
              <div>
                <p className={`font-semibold text-sm ${(certidoesAlert?.vencidas ?? 0) > 0 ? "text-red-700" : "text-amber-700"}`}>
                  Carteira de Certidões — atenção necessária
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {(certidoesAlert?.vencidas ?? 0) > 0 && <span className="text-red-600 font-medium">{certidoesAlert?.vencidas ?? 0} vencida(s)</span>}
                  {(certidoesAlert?.vencidas ?? 0) > 0 && (certidoesAlert?.vencendo ?? 0) > 0 && " · "}
                  {(certidoesAlert?.vencendo ?? 0) > 0 && <span className="text-amber-600 font-medium">{certidoesAlert?.vencendo ?? 0} vencendo em breve</span>}
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
          </div>
        </Link>
      )}

        {/* Relatórios Fixados */}
        {canViewPinned && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h5 className="text-[15px] font-semibold" style={{ color: "var(--app-text-heading)" }}>Relatórios Fixados</h5>
                <p className="text-[13px] mt-0.5" style={{ color: "var(--app-text-muted)" }}>Acesso rápido aos seus relatórios BI mais importantes</p>
              </div>
            </div>

            {(reportsQuery.isLoading || schemaQuery.isLoading || loading) && (
              <div className="space-y-4">
                {[1, 2].map((i) => (
                  <div key={i} className="h-32 rounded-lg bg-slate-200 animate-pulse" />
                ))}
              </div>
            )}

            {!reportsQuery.isLoading && !schemaQuery.isLoading && !loading && pinnedReports.length === 0 && (
              <div className="rounded-xl overflow-hidden" style={{ background: "var(--app-surface)", border: "1px solid var(--app-border)", boxShadow: "0 2px 10px rgba(0,0,0,0.07)" }}>
                <div style={{ height: 4, background: "var(--app-primary)" }} />
                <div className="p-8 text-center">
                  <div className="h-12 w-12 rounded-xl mx-auto mb-4 flex items-center justify-center" style={{ background: "var(--app-primary-light)" }}>
                    <span className="text-2xl">📊</span>
                  </div>
                  <p className="text-[14px] font-medium mb-1" style={{ color: "var(--app-text-heading)" }}>Nenhum relatório fixado</p>
                  <p className="text-[13px] mb-4" style={{ color: "var(--app-text-muted)" }}>Crie seus relatórios no BI Studio e fixe-os para acesso rápido aqui.</p>
                  <Link href="/config/relatorios">
                    <Button size="sm" style={{ background: "var(--app-primary)", color: "#fff" }}>
                      Ir para BI Studio
                    </Button>
                  </Link>
                </div>
              </div>
            )}

            {!reportsQuery.isLoading && !schemaQuery.isLoading && !loading && pinnedReports.length > 0 && (
              <div className="grid gap-6">
                {pinnedReports.map((report) => {
                  const columns =
                    schemaQuery.data?.tables.find((table) => table.name === report.config.table)?.columns || [];
                  return <PinnedReportCard key={report.id} report={report} columns={columns} />;
                })}
              </div>
            )}
          </div>
        )}
    <OnboardingChecklist />
  </>
  );
}

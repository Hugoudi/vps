"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle, FileText, Home, ListChecks, Settings, FileCheck,
  Receipt, LogOut, Search, X, ChevronRight, Bell, Building2, BookOpen, ShieldCheck,
  Radio, Rocket, LayoutDashboard, Menu, DollarSign, Banknote, Stamp, ScrollText, TrendingUp, BarChart2, Users, KeyRound, Zap, Target,
} from "lucide-react";
import { useUser } from "@/lib/user-context";
import { WhatsappRequiredModal } from "@/components/whatsapp-required-modal";

type OrgPlan = 'FREE' | 'PROFESSIONAL' | 'EMPRESARIAL' | 'PERSONALIZADO' | 'PRO';
type NavItem = { href: string; label: string; icon: React.ElementType; badge?: string; requiredPlan?: OrgPlan };
type NavGroup = { label: string; items: NavItem[] };

// Nível numérico do plano (para comparação)
function _planLevel(plan: OrgPlan | undefined | null): number {
  switch (plan) {
    case 'PROFESSIONAL':
    case 'PRO':           return 2; // legado
    case 'EMPRESARIAL':   return 3;
    case 'PERSONALIZADO': return 4;
    default:              return 0; // FREE / null
  }
}

const PLAN_NAMES: Record<OrgPlan, string> = {
  FREE: 'Gratuito', PROFESSIONAL: 'Profissional',
  PRO: 'Profissional', // legado
  EMPRESARIAL: 'Empresarial', PERSONALIZADO: 'Personalizado',
};

const navGroups: NavGroup[] = [
  {
    label: "Principal",
    items: [
      { href: "/",       label: "Resumo", icon: Home },
      { href: "/search", label: "Busca",  icon: Search },
    ],
  },
  {
    label: "Operacional",
    items: [
      { href: "/alerts",    label: "Busca Licitações",  icon: Bell },
      { href: "/sicx",      label: "Sicx",             icon: Zap },
      { href: "/imports",   label: "Importações",      icon: FileText },
      { href: "/bids",      label: "Licitações",       icon: ListChecks },
      { href: "/proposals",     label: "Propostas",         icon: FileCheck,  requiredPlan: "PROFESSIONAL" },
      { href: "/meu-desempenho",  label: "Meu Desempenho",    icon: BarChart2,   requiredPlan: "PROFESSIONAL" },
    ],
  },
  {
    label: "Ferramentas",
    items: [
      { href: "/precos",               label: "Radar de Preços",       icon: Target },
      { href: "/nicho",                label: "Raio-X do Nicho",       icon: BarChart2 },
      { href: "/monitor",              label: "Monitor de Pregão",     icon: Radio,       requiredPlan: "PROFESSIONAL" },
      { href: "/inteligencia-mercado", label: "Inteligência de Mercado", icon: TrendingUp,  requiredPlan: "EMPRESARIAL" },
    ],
  },
  {
    label: "Gestão Pós-Ganho",
    items: [
      { href: "/atas",       label: "ATAs",     icon: DollarSign, requiredPlan: "EMPRESARIAL" },
      { href: "/empenhos",   label: "Empenhos", icon: Receipt,    requiredPlan: "EMPRESARIAL" },
      { href: "/financeiro", label: "Banco",    icon: Banknote,   requiredPlan: "EMPRESARIAL" },
    ],
  },
  {
    label: "Documentos",
    items: [
      { href: "/impugnacao",  label: "Impugnação",  icon: Stamp,      requiredPlan: "PROFESSIONAL" },
      { href: "/declaracoes", label: "Declarações", icon: ScrollText, requiredPlan: "PROFESSIONAL" },
      { href: "/certidoes",   label: "Certidões",   icon: ShieldCheck,requiredPlan: "PROFESSIONAL" },
    ],
  },
  {
    label: "Dados",
    items: [
      { href: "/companies", label: "Empresas", icon: Building2 },
      { href: "/catalog",   label: "Catálogo", icon: BookOpen,   requiredPlan: "PROFESSIONAL" },
    ],
  },
  {
    label: "Sistema",
    items: [
      { href: "/config", label: "Configuração", icon: Settings },
    ],
  },
  {
    label: "Superadmin",
    items: [
      { href: "/admin",               label: "Admin Dashboard",  icon: LayoutDashboard },
      { href: "/admin/feature-flags", label: "Feature Flags ??", icon: Rocket },
      { href: "/inteligencia-mercado", label: "Inteligência de Mercado (Admin)", icon: TrendingUp },
      { href: "/licitantes", label: "Prospecção de Licitantes", icon: Users },
    ],
  },
];

const allNavItems = navGroups.flatMap(g => g.items);

function canAccessPath(path: string, u: any): boolean {
  if (!u) return false;
  // Rotas superadmin  apenas isSuperAdmin
  if (path.startsWith("/admin")) return !!u.isSuperAdmin;
  if (u.role === "ADMIN") return true;
  if (path === "/" || path.startsWith("/search")) return true;
  if (path.startsWith("/config/users")) return !!u.canAccessConfig && !!u.canManageUsers;
  if (path.startsWith("/config"))    return !!u.canAccessConfig;
  if (path.startsWith("/bids") || path.startsWith("/imports") || path.startsWith("/labs/ia")) return !!u.canViewBids;
  if (path.startsWith("/alerts")) return !!u.canViewBids;
  if (path.startsWith("/precos")) return !!u.canViewBids;
  if (path.startsWith("/nicho"))  return !!u.canViewBids;
  if (path.startsWith("/inteligencia-mercado")) return !!u.canViewProposals || !!u.isSuperAdmin;
  if (path.startsWith("/licitantes")) return !!u.isSuperAdmin;
  if (path.startsWith("/meu-desempenho")) return !!u.canViewBids;
  if (path.startsWith("/proposals")) return !!u.canViewProposals;
  if (path.startsWith("/atas"))      return !!u.canViewAtas;
  if (path.startsWith("/empenhos"))  return !!u.canViewCommitments;
  if (path.startsWith("/financeiro")) return !!u.canAccessConfig;
  if (path.startsWith("/certidoes")) return !!u.canViewBids;
  if (path.startsWith("/companies") || path.startsWith("/catalog")) return !!u.canViewBids || !!u.canViewProposals;
  if (path.startsWith("/impugnacao") || path.startsWith("/declaracoes")) return !!u.canViewBids || !!u.canViewProposals;
  return true;
}

export function SidebarLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router   = useRouter();
  const { user, loaded: userLoaded } = useUser();

  const [greeting,              setGreeting]              = useState("");
  const [resendingVerification, setResendingVerification] = useState(false);
  const [verificationSent,      setVerificationSent]      = useState(false);
  const [dismissedBanners,      setDismissedBanners]      = useState<Set<string>>(new Set());
  const [userMenuOpen,          setUserMenuOpen]          = useState(false);
  const [notifOpen,             setNotifOpen]             = useState(false);
  const [mobileSidebarOpen,     setMobileSidebarOpen]     = useState(false);
  const [pwModalOpen,           setPwModalOpen]           = useState(false);
  const [pwForm, setPwForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const notifRef    = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const calc = () => {
      const h = new Date().getHours();
      return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
    };
    setGreeting(calc());
    const t = setInterval(() => setGreeting(calc()), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!userLoaded || !user) return;
    if (!canAccessPath(pathname, user)) router.replace("/");
  }, [userLoaded, user, pathname, router]);

  // Redireciona para /blocked se a org estiver suspensa ou cancelada
  useEffect(() => {
    if (!userLoaded || !user) return;
    const status = user.organization?.status;
    // /config/plan fica acessível para org suspensa — é o paywall de
    // reativação. Sem essa exceção o usuário expirado caía em um loop
    // /blocked → "Ver planos" → /blocked e não conseguia pagar.
    // /checkout/* também: o middleware já libera, mas este efeito rodava antes
    // do early-return de rota pública e jogava o suspenso para /blocked em ~2s.
    if (!user.isSuperAdmin && (status === "SUSPENDED" || status === "CANCELLED") && pathname !== "/blocked" && pathname !== "/config/plan" && !pathname.startsWith("/checkout")) {
      router.replace("/blocked");
    }
  }, [userLoaded, user, pathname, router]);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) setUserMenuOpen(false);
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setNotifOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  function dismissBanner(key: string) {
    setDismissedBanners(prev => new Set([...prev, key]));
  }

  async function resendVerification() {
    if (!user?.email) return;
    setResendingVerification(true);
    try {
      await fetch("/api/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email }),
      });
      setVerificationSent(true);
    } finally {
      setResendingVerification(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    setTimeout(() => { window.location.href = "/login"; }, 100);
  }

  async function handleChangePassword() {
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setPwMsg({ ok: false, text: "As senhas não coincidem" });
      return;
    }
    if (pwForm.newPassword.length < 8) {
      setPwMsg({ ok: false, text: "A nova senha deve ter pelo menos 8 caracteres" });
      return;
    }
    setPwSaving(true);
    setPwMsg(null);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: pwForm.currentPassword, newPassword: pwForm.newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPwMsg({ ok: false, text: data.error || "Erro ao alterar senha" });
      } else {
        setPwMsg({ ok: true, text: "Senha alterada com sucesso!" });
        setPwForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
        setTimeout(() => { setPwModalOpen(false); setPwMsg(null); }, 2000);
      }
    } finally {
      setPwSaving(false);
    }
  }

  const PUBLIC = ["/login", "/signup", "/forgot-password", "/reset-password", "/verify-email", "/invite", "/convite", "/unsubscribe", "/apresentacao", "/homologacao", "/checkout", "/config/plan", "/termos", "/privacidade", "/boas-vindas", "/welcome", "/landing", "/landpage"];
  const isPublicPath = PUBLIC.some(p => pathname === p || pathname.startsWith(p + "/"));
  const isLanding = pathname === "/" && (!userLoaded || !user);
  if (isPublicPath || isLanding) return <>{children}</>;

  const currentLabel = allNavItems.find(n => n.href !== "/" && (pathname === n.href || pathname.startsWith(n.href + "/")))?.label
    ?? (pathname === "/" ? "Resumo" : "");

  return (
    <div className="flex h-screen overflow-hidden" style={{ background: "var(--background)" }}>

      {/* -- Backdrop mobile -- */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      {/* -- Sidebar -- */}
      <aside
        className={`fixed md:relative inset-y-0 left-0 z-50 flex flex-col h-full shrink-0 transition-transform duration-300 md:translate-x-0 ${
          mobileSidebarOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        }`}
        style={{ width: "var(--sidebar-width)", background: "var(--sidebar-bg)", borderRight: "1px solid var(--sidebar-border)" }}
      >
        {/* Logo */}
        <div className="flex items-center justify-center px-4 shrink-0" style={{ height: 72, borderBottom: "1px solid var(--sidebar-border)" }}>
          <img src="/logo_oficial.png" alt="LiciteAgora" className="w-full h-auto object-contain" style={{ maxHeight: 60 }} />
        </div>

        {/* Nav grupos */}
        <nav className="flex-1 py-4 px-3 overflow-y-auto space-y-4">
          {navGroups.map((group) => {
            // Só mostra o grupo Superadmin para o usuário superadmin
            if (group.label === "Superadmin" && user?.email !== "hugovieira1981@gmail.com") return null;
            const orgPlan = (user?.organization?.plan ?? 'FREE') as OrgPlan;
            const orgStatus = user?.organization?.status ?? 'TRIAL';
            const trialEndsAt = user?.organization?.trialEndsAt ? new Date(user.organization.trialEndsAt) : null;
            // Durante o trial (7 dias), tudo fica habilitado — usuário pode testar tudo
            const isTrialActive = orgStatus === 'TRIAL' && (!trialEndsAt || trialEndsAt > new Date());
            const isSuperAdmin = user?.email === "hugovieira1981@gmail.com";
            const visible = group.items.filter(item => {
              if (!userLoaded || !user || !canAccessPath(item.href, user)) return false;
              // Superadmin ve todos os itens, independente de plano/trial
              if (isSuperAdmin) return true;
              // Durante o trial, mostra todos os itens independente do plano
              if (isTrialActive) return true;
              // BF: quem veio da Black Friday acessa tudo do Empresarial
              // (oferta "completa" a R$97 — bfPromo é vitalício na org)
              const effPlan: OrgPlan = (user?.organization as { bfPromo?: boolean } | undefined)?.bfPromo ? "EMPRESARIAL" : orgPlan;
              // Fora do trial, oculta itens bloqueados pelo plano
              if (!!item.requiredPlan && _planLevel(effPlan) < _planLevel(item.requiredPlan)) return false;
              return true;
            });
            if (visible.length === 0) return null;
            return (
              <div key={group.label}>
                <p className="px-3 mb-1 text-[10px] font-semibold uppercase tracking-widest" style={{ color: "var(--sidebar-section-label)" }}>
                  {group.label}
                </p>
                <div className="space-y-0.5">
                  {visible.map((item) => {
                    const exact = item.href === "/";
                    const isActive = exact ? pathname === "/" : pathname === item.href || pathname.startsWith(item.href + "/");
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className="flex items-center gap-2.5 rounded-lg px-3 py-[9px] text-[13px] font-medium transition-colors duration-150"
                        style={isActive
                          ? { background: "var(--app-accent)", color: "#ffffff" }
                          : { color: "var(--sidebar-text)" }}
                        onMouseEnter={e => { if (!isActive) (e.currentTarget as HTMLAnchorElement).style.background = "var(--sidebar-active-bg)"; }}
                        onMouseLeave={e => { if (!isActive) (e.currentTarget as HTMLAnchorElement).style.background = ""; }}
                      >
                        <Icon className="h-[15px] w-[15px] shrink-0" style={{ color: isActive ? "#fff" : "var(--sidebar-icon)" }} />
                        <span className="flex-1 truncate">{item.label}</span>
                        {item.badge && !isActive && (
                          <span className="h-4 min-w-[16px] rounded-full text-white text-[9px] font-bold flex items-center justify-center px-1" style={{ background: "var(--app-accent)" }}>
                            {item.badge}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* User card */}
        {user && (
          <div className="shrink-0 px-3 py-3" style={{ borderTop: "1px solid var(--sidebar-border)" }}>
            <div className="flex items-center gap-2.5 rounded-xl px-3 py-2.5" style={{ background: "var(--sidebar-active-bg)" }}>
              <div className="h-8 w-8 rounded-full flex items-center justify-center font-bold text-[12px] text-white shrink-0" style={{ background: "var(--app-accent)" }}>
                {user.name.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-semibold text-white truncate leading-tight">{user.name.split(" ")[0]}</p>
                <p className="text-[11px] truncate" style={{ color: "var(--sidebar-text)" }}>{user.role}</p>
              </div>
              <button onClick={handleLogout} title="Sair" className="shrink-0 p-1.5 rounded-lg transition-colors" style={{ color: "var(--sidebar-text)" }}
                onMouseEnter={e => (e.currentTarget as HTMLButtonElement).style.background = "rgba(244,106,106,0.2)"}
                onMouseLeave={e => (e.currentTarget as HTMLButtonElement).style.background = ""}>
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </aside>

      {/* -- Main area -- */}
      <div className="flex flex-col flex-1 overflow-hidden min-w-0">

        {/* Topbar */}
        <header className="shrink-0 flex items-center px-4 md:px-6 gap-3 border-b" style={{ height: 64, background: "var(--app-surface)", borderColor: "var(--app-border)" }}>
          {/* Hamburguer mobile */}
          <button
            className="md:hidden flex items-center justify-center h-9 w-9 rounded-lg shrink-0"
            style={{ border: "1px solid var(--app-border)" }}
            onClick={() => setMobileSidebarOpen(o => !o)}
            aria-label="Abrir menu"
          >
            <Menu className="h-4 w-4" style={{ color: "var(--app-text-muted)" }} />
          </button>

          <div className="hidden md:flex items-center gap-1.5 text-[12px]" style={{ color: "var(--app-text-muted)" }}>
            <Home className="h-3.5 w-3.5 shrink-0 opacity-50" />
            <ChevronRight className="h-3 w-3 shrink-0 opacity-30" />
            <span className="font-semibold" style={{ color: "var(--app-text-heading)" }}>{currentLabel}</span>
          </div>
          <div className="flex-1" />

          {/* Busca */}
          <Link href="/search" className="hidden lg:flex items-center gap-2 rounded-lg px-3 py-2 text-[12px] transition-colors" style={{ background: "var(--app-surface-muted)", border: "1px solid var(--app-border)", width: 200, color: "var(--app-text-muted)" }}>
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span>Buscar...</span>
          </Link>

          {/* Notificações */}
          <div className="relative" ref={notifRef}>
            <button onClick={() => setNotifOpen(o => !o)} className="flex items-center justify-center h-9 w-9 rounded-lg transition-colors"
              style={{ background: notifOpen ? "var(--app-surface-muted)" : "transparent", border: "1px solid var(--app-border)" }}>
              <Bell className="h-4 w-4" style={{ color: "var(--app-text-muted)" }} />
            </button>
            {notifOpen && (
              <div className="absolute right-0 top-11 z-50 rounded-xl shadow-2xl border overflow-hidden" style={{ width: 300, background: "var(--app-surface)", borderColor: "var(--app-border)" }}>
                <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: "var(--app-border)" }}>
                  <span className="text-[13px] font-semibold" style={{ color: "var(--app-text-heading)" }}>Notificações</span>
                  <button onClick={() => setNotifOpen(false)}><X className="h-3.5 w-3.5" style={{ color: "var(--app-text-muted)" }} /></button>
                </div>
                <div className="flex flex-col items-center justify-center py-10 gap-2">
                  <Bell className="h-8 w-8 opacity-20" style={{ color: "var(--app-text-muted)" }} />
                  <p className="text-[12px]" style={{ color: "var(--app-text-muted)" }}>Nenhuma notificação</p>
                </div>
              </div>
            )}
          </div>

          {/* Badge org */}
          {user?.organization && (
            <div className="hidden sm:flex items-center gap-1.5">
              <span className="text-[11px] rounded-lg px-2.5 py-1 border font-medium" style={{ color: "var(--app-text-muted)", borderColor: "var(--app-border)", background: "var(--app-surface-muted)" }}>
                {user.organization.name}
              </span>
              {user.organization.status === "TRIAL" && (
                <span className="text-[11px] rounded-lg px-2.5 py-1 font-semibold" style={{ background: "var(--app-warning-light)", color: "#92640a" }}>Trial</span>
              )}
            </div>
          )}

          {/* Avatar dropdown */}
          <div className="relative" ref={userMenuRef}>
            <button onClick={() => setUserMenuOpen(o => !o)} className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 transition-colors"
              style={{ background: userMenuOpen ? "var(--app-surface-muted)" : "transparent", border: "1px solid var(--app-border)" }}>
              <div className="h-7 w-7 rounded-full flex items-center justify-center font-bold text-[11px] text-white shrink-0" style={{ background: "var(--app-accent)" }}>
                {user?.name?.charAt(0).toUpperCase() ?? "?"}
              </div>
              <span className="hidden lg:block text-[12px] font-medium truncate max-w-[90px]" style={{ color: "var(--app-text-heading)" }}>
                {greeting}, {user?.name?.split(" ")[0] ?? ""}
              </span>
              <ChevronRight className="h-3 w-3 rotate-90 opacity-40 shrink-0" style={{ color: "var(--app-text-muted)" }} />
            </button>
            {userMenuOpen && (
              <div className="absolute right-0 top-11 z-50 rounded-xl shadow-2xl border overflow-hidden" style={{ width: 220, background: "var(--app-surface)", borderColor: "var(--app-border)" }}>
                <div className="px-4 py-3 border-b" style={{ borderColor: "var(--app-border)", background: "var(--app-surface-muted)" }}>
                  <p className="text-[13px] font-semibold truncate" style={{ color: "var(--app-text-heading)" }}>{user?.name}</p>
                  <p className="text-[11px] truncate" style={{ color: "var(--app-text-muted)" }}>{user?.email}</p>
                  {user?.organization && <p className="text-[11px] truncate mt-0.5" style={{ color: "var(--app-text-muted)" }}>{user.organization.name}</p>}
                </div>
                <div className="py-1">
                  <Link href="/config" onClick={() => setUserMenuOpen(false)}
                    className="flex items-center gap-2.5 px-4 py-2 text-[12px] transition-colors" style={{ color: "var(--app-text)" }}
                    onMouseEnter={e => (e.currentTarget as HTMLAnchorElement).style.background = "var(--app-surface-muted)"}
                    onMouseLeave={e => (e.currentTarget as HTMLAnchorElement).style.background = ""}>
                    <Settings className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--app-text-muted)" }} />
                    Configurações
                  </Link>
                  <button onClick={() => { setUserMenuOpen(false); setPwModalOpen(true); setPwMsg(null); }}
                    className="w-full flex items-center gap-2.5 px-4 py-2 text-[12px] transition-colors" style={{ color: "var(--app-text)" }}
                    onMouseEnter={e => (e.currentTarget as HTMLButtonElement).style.background = "var(--app-surface-muted)"}
                    onMouseLeave={e => (e.currentTarget as HTMLButtonElement).style.background = ""}>
                    <KeyRound className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--app-text-muted)" }} />
                    Alterar senha
                  </button>
                  <button onClick={handleLogout} className="w-full flex items-center gap-2.5 px-4 py-2 text-[12px] transition-colors" style={{ color: "var(--app-danger)" }}
                    onMouseEnter={e => (e.currentTarget as HTMLButtonElement).style.background = "var(--app-danger-light)"}
                    onMouseLeave={e => (e.currentTarget as HTMLButtonElement).style.background = ""}>
                    <LogOut className="h-3.5 w-3.5 shrink-0" />
                    Sair da conta
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Banners */}
        {user && !user.emailVerifiedAt && user.role !== "ADMIN" && !dismissedBanners.has("email-verify") && (
          <div className="flex items-center gap-3 px-5 py-2 text-[12px] shrink-0" style={{ background: "#fffbeb", borderBottom: "1px solid #fde68a" }}>
            <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />
            <span className="flex-1 text-amber-800">
              Confirme seu email.{" "}
              {verificationSent ? <strong>Email enviado!</strong> : (
                <button onClick={resendVerification} disabled={resendingVerification} className="underline font-semibold disabled:opacity-60">
                  {resendingVerification ? "Enviando..." : "Reenviar"}
                </button>
              )}
            </span>
            <button onClick={() => dismissBanner("email-verify")} className="text-amber-400 hover:text-amber-600 shrink-0"><X className="h-3.5 w-3.5" /></button>
          </div>
        )}

        {user?.organization?.status === "TRIAL" && !dismissedBanners.has("trial") && pathname !== "/config/plan" && (() => {
          const trialEnd = user.organization.trialEndsAt ? new Date(user.organization.trialEndsAt) : null;
          const daysLeft = trialEnd ? Math.ceil((trialEnd.getTime() - Date.now()) / 86400000) : null;
          if (!trialEnd || daysLeft === null || daysLeft < 0) return null;
          const urgent = daysLeft <= 3;
          return (
            <div className="flex items-center gap-3 px-5 py-2 text-[12px] shrink-0"
              style={{ background: urgent ? "#fef2f2" : "var(--app-primary-light)", borderBottom: urgent ? "1px solid #fecaca" : "1px solid #c7d2fe" }}>
              <span className="flex-1" style={{ color: urgent ? "#991b1b" : "var(--app-primary)" }}>
                {urgent ? `?? Trial expira em ${daysLeft} dia${daysLeft !== 1 ? "s" : ""}. ` : `?? Trial ativo: ${daysLeft} dia${daysLeft !== 1 ? "s" : ""} restante${daysLeft !== 1 ? "s" : ""}. `}
                <Link href="/config/plan" className="underline font-semibold">Ver planos</Link>
              </span>
              <button onClick={() => dismissBanner("trial")} style={{ color: urgent ? "#ef4444" : "var(--app-primary)" }}><X className="h-3.5 w-3.5" /></button>
            </div>
          );
        })()}

        <main className="flex-1 overflow-y-auto overflow-x-hidden">
          <div className="p-6 md:p-7 max-w-[1400px] w-full">
            {children}
          </div>
        </main>
      </div>

      <WhatsappRequiredModal />

      {/* Modal Alterar Senha */}
      {pwModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50" onClick={() => !pwSaving && setPwModalOpen(false)}>
          <div className="bg-white rounded-xl p-6 max-w-sm w-full mx-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <KeyRound className="h-4 w-4" /> Alterar senha
              </h3>
              <button onClick={() => !pwSaving && setPwModalOpen(false)}><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-slate-600">Senha atual</label>
                <input
                  type="password"
                  value={pwForm.currentPassword}
                  onChange={(e) => setPwForm(f => ({ ...f, currentPassword: e.target.value }))}
                  className="w-full mt-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  disabled={pwSaving}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Nova senha</label>
                <input
                  type="password"
                  value={pwForm.newPassword}
                  onChange={(e) => setPwForm(f => ({ ...f, newPassword: e.target.value }))}
                  className="w-full mt-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  disabled={pwSaving}
                  placeholder="Mínimo 8 caracteres"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Confirmar nova senha</label>
                <input
                  type="password"
                  value={pwForm.confirmPassword}
                  onChange={(e) => setPwForm(f => ({ ...f, confirmPassword: e.target.value }))}
                  className="w-full mt-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  disabled={pwSaving}
                />
              </div>
              {pwMsg && (
                <p className={`text-xs font-medium ${pwMsg.ok ? "text-green-600" : "text-red-600"}`}>{pwMsg.text}</p>
              )}
              <div className="flex gap-2 justify-end pt-1">
                <button onClick={() => setPwModalOpen(false)} disabled={pwSaving}
                  className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50">
                  Cancelar
                </button>
                <button onClick={handleChangePassword} disabled={pwSaving || !pwForm.currentPassword || !pwForm.newPassword}
                  className="px-3 py-1.5 text-sm rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50">
                  {pwSaving ? "Salvando..." : "Alterar senha"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

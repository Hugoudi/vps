"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ListChecks, AlertTriangle, Receipt, FileCheck, AlertCircle, Clock, ArrowRight } from "lucide-react";

type HomeStatsPermissions = {
  role?: string;
  canViewBids?: boolean;
  canViewProposals?: boolean;
  canViewAtas?: boolean;
  canViewCommitments?: boolean;
  canViewHomeBids?: boolean;
  canViewHomeAtas?: boolean;
  canViewHomeProposals?: boolean;
  canViewHomeCommitments?: boolean;
  canViewHomeExpiredAtas?: boolean;
  canViewHomeExpiringSoonAtas?: boolean;
};

type StatCard = {
  title: string;
  value: number;
  icon: React.ElementType;
  iconBg: string;
  iconColor: string;
  topBorder: string;
  href: string;
  label: string;
};

type AlertCard = {
  title: string;
  value: number;
  icon: React.ElementType;
  iconBg: string;
  iconColor: string;
  topBorder: string;
  href: string;
  badge: string;
};

export function DashboardStats({ permissions }: { permissions?: HomeStatsPermissions | null }) {
  const [stats, setStats] = useState({
    bids: 0, atas: 0, commitments: 0, proposals: 0,
    expiredAtas: 0, expiringSoonAtas: 0, overdueCommitments: 0, dueSoonCommitments: 0,
  });
  const [loading, setLoading] = useState(true);

  const isAdmin = permissions?.role === "ADMIN";
  const canShowBids        = isAdmin || (!!permissions?.canViewBids      && !!permissions?.canViewHomeBids);
  const canShowAtas        = isAdmin || (!!permissions?.canViewAtas      && !!permissions?.canViewHomeAtas);
  const canShowProposals   = isAdmin || (!!permissions?.canViewProposals && !!permissions?.canViewHomeProposals);
  const canShowCommitments = isAdmin || (!!permissions?.canViewCommitments && !!permissions?.canViewHomeCommitments);
  const canShowExpiredAtas       = isAdmin || (!!permissions?.canViewAtas && !!permissions?.canViewHomeExpiredAtas);
  const canShowExpiringSoonAtas  = isAdmin || (!!permissions?.canViewAtas && !!permissions?.canViewHomeExpiringSoonAtas);
  const canShowCommitmentsAlerts = isAdmin || (!!permissions?.canViewCommitments && !!permissions?.canViewHomeCommitments);

  useEffect(() => {
    fetch("/api/dashboard/stats")
      .then(r => r.json())
      .then(data => { setStats(data); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  const mainStats: StatCard[] = [
    { title: "Licitações",  value: stats.bids,        icon: ListChecks,   iconBg: "#e8edf8", iconColor: "#1c3572", topBorder: "#1c3572", href: "/bids",      label: "processos ativos" },
    { title: "ATAs",        value: stats.atas,        icon: AlertTriangle, iconBg: "#fff0e0", iconColor: "#f07a0a", topBorder: "#f07a0a", href: "/atas",      label: "registros de preço" },
    { title: "Propostas",   value: stats.proposals,   icon: FileCheck,    iconBg: "#d7f5eb", iconColor: "#34c38f", topBorder: "#34c38f", href: "/proposals", label: "propostas cadastradas" },
    { title: "Empenhos",    value: stats.commitments, icon: Receipt,      iconBg: "#e3f0fd", iconColor: "#50a5f1", topBorder: "#50a5f1", href: "/empenhos",  label: "empenhos abertos" },
  ];

  const alertStats: AlertCard[] = [
    { title: "ATAs Vencidas",                 value: stats.expiredAtas,          icon: AlertCircle, iconBg: "#fde8e8", iconColor: "#f46a6a", topBorder: "#f46a6a", href: "/atas",     badge: "Atenção" },
    { title: "ATAs Vencendo em Breve",        value: stats.expiringSoonAtas,     icon: Clock,       iconBg: "#fff0e0", iconColor: "#f07a0a", topBorder: "#f07a0a", href: "/atas",     badge: "Alerta" },
    { title: "Empenhos Vencidos",             value: stats.overdueCommitments,   icon: AlertCircle, iconBg: "#fde8e8", iconColor: "#f46a6a", topBorder: "#f46a6a", href: "/empenhos", badge: "Atenção" },
    { title: "Empenhos Entregando em Breve",  value: stats.dueSoonCommitments,   icon: Clock,       iconBg: "#fff0e0", iconColor: "#f07a0a", topBorder: "#f07a0a", href: "/empenhos", badge: "Alerta" },
  ];

  const visibleMainStats = mainStats.filter(s => {
    if (s.title === "Licitações") return canShowBids;
    if (s.title === "ATAs")       return canShowAtas;
    if (s.title === "Propostas")  return canShowProposals;
    if (s.title === "Empenhos")   return canShowCommitments;
    return true;
  });

  const visibleAlertStats = alertStats.filter(s => {
    if (s.title === "ATAs Vencidas")               return canShowExpiredAtas;
    if (s.title === "ATAs Vencendo em Breve")      return canShowExpiringSoonAtas;
    if (s.title.startsWith("Empenhos"))            return canShowCommitmentsAlerts;
    return true;
  });

  if (!visibleMainStats.length && !visibleAlertStats.length) return null;

  return (
    <div className="space-y-5">
      {/* ── Cards principais ─────────────────────────────────────────── */}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {visibleMainStats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Link key={stat.title} href={stat.href} className="group block rounded-xl overflow-hidden transition-transform hover:-translate-y-0.5"
              style={{ background: "var(--app-surface)", boxShadow: "0 2px 10px rgba(0,0,0,0.07)", border: "1px solid var(--app-border)" }}>
              {/* Top border colorida */}
              <div style={{ height: 4, background: stat.topBorder }} />

              <div className="p-5">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-[12px] font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--app-text-muted)" }}>
                      {stat.title}
                    </p>
                    <p className="text-[32px] font-bold leading-none" style={{ color: "var(--app-text-heading)" }}>
                      {loading ? <span className="text-[20px] opacity-30">—</span> : stat.value}
                    </p>
                    <p className="text-[11px] mt-1.5" style={{ color: "var(--app-text-muted)" }}>{stat.label}</p>
                  </div>
                  <div className="h-12 w-12 rounded-xl flex items-center justify-center shrink-0" style={{ background: stat.iconBg }}>
                    <Icon className="h-6 w-6" style={{ color: stat.iconColor }} />
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="flex items-center gap-1 px-5 py-2.5 border-t text-[11px] font-medium transition-colors group-hover:opacity-100"
                style={{ borderColor: "var(--app-border)", color: stat.iconColor, background: stat.iconBg + "55" }}>
                <span>Ver detalhes</span>
                <ArrowRight className="h-3 w-3" />
              </div>
            </Link>
          );
        })}
      </div>

      {/* ── Cards de alerta ──────────────────────────────────────────── */}
      {visibleAlertStats.length > 0 && (
        <div className={`grid gap-5 ${visibleAlertStats.length > 2 ? "sm:grid-cols-2 lg:grid-cols-4" : visibleAlertStats.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-1 max-w-sm"}`}>
          {visibleAlertStats.map((stat) => {
            const Icon = stat.icon;
            const hasAlert = stat.value > 0;
            return (
              <Link key={stat.title} href={stat.href} className="group block rounded-xl overflow-hidden transition-transform hover:-translate-y-0.5"
                style={{ background: "var(--app-surface)", boxShadow: "0 2px 10px rgba(0,0,0,0.07)", border: hasAlert ? `1px solid ${stat.topBorder}44` : "1px solid var(--app-border)" }}>
                <div style={{ height: 4, background: hasAlert ? stat.topBorder : "var(--app-border)" }} />

                <div className="p-5">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-[12px] font-semibold uppercase tracking-wider mb-1" style={{ color: "var(--app-text-muted)" }}>
                        {stat.title}
                      </p>
                      <p className="text-[32px] font-bold leading-none" style={{ color: hasAlert ? stat.iconColor : "var(--app-text-heading)" }}>
                        {loading ? <span className="text-[20px] opacity-30">—</span> : stat.value}
                      </p>
                      {hasAlert && (
                        <span className="inline-block mt-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full text-white" style={{ background: stat.iconColor }}>
                          {stat.badge}
                        </span>
                      )}
                    </div>
                    <div className="h-12 w-12 rounded-xl flex items-center justify-center shrink-0" style={{ background: hasAlert ? stat.iconBg : "var(--app-surface-muted)" }}>
                      <Icon className="h-6 w-6" style={{ color: hasAlert ? stat.iconColor : "var(--app-text-muted)" }} />
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 px-5 py-2.5 border-t text-[11px] font-medium"
                  style={{ borderColor: "var(--app-border)", color: hasAlert ? stat.iconColor : "var(--app-text-muted)", background: hasAlert ? stat.iconBg + "55" : "var(--app-surface-muted)" }}>
                  <span>Ver detalhes</span>
                  <ArrowRight className="h-3 w-3" />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

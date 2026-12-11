import { cn } from "@/lib/utils";
import React from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

export type Breadcrumb = {
  label: string;
  href?: string;
};

type PageHeaderProps = {
  title: string;
  subtitle?: string;
  breadcrumbs?: Breadcrumb[];
  actions?: React.ReactNode;
  className?: string;
};

/**
 * Cabeçalho de página padronizado (estilo Admiria).
 * Exibe título, subtítulo opcional, breadcrumbs e área de ações (botões).
 *
 * @example
 * <PageHeader
 *   title="Licitações"
 *   breadcrumbs={[{ label: 'Início', href: '/' }, { label: 'Licitações' }]}
 *   actions={<Button>Nova</Button>}
 * />
 */
export function PageHeader({ title, subtitle, breadcrumbs, actions, className }: PageHeaderProps) {
  return (
    <div className={cn("flex flex-col gap-1 mb-5", className)}>
      {/* Breadcrumb */}
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav className="flex items-center gap-1 text-[12px] text-[var(--app-text-muted)]">
          {breadcrumbs.map((crumb, i) => (
            <React.Fragment key={i}>
              {i > 0 && <ChevronRight className="h-3 w-3 opacity-60 shrink-0" />}
              {crumb.href ? (
                <Link
                  href={crumb.href}
                  className="hover:text-[var(--app-primary)] transition-colors"
                >
                  {crumb.label}
                </Link>
              ) : (
                <span className="text-[var(--app-text)]">{crumb.label}</span>
              )}
            </React.Fragment>
          ))}
        </nav>
      )}

      {/* Title row */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h4 className="text-[18px] font-semibold text-[var(--app-text-heading)] leading-tight">
            {title}
          </h4>
          {subtitle && (
            <p className="text-[13px] text-[var(--app-text-muted)] mt-0.5">{subtitle}</p>
          )}
        </div>
        {actions && (
          <div className="flex items-center gap-2 shrink-0">{actions}</div>
        )}
      </div>
    </div>
  );
}

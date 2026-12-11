import { cn } from "@/lib/utils";
import React from "react";

const variants = {
  default:     "bg-[var(--app-primary-light)] text-[var(--app-primary)]",
  secondary:   "bg-[var(--muted)] text-[var(--app-text-muted)]",
  destructive: "bg-[var(--app-danger-light)] text-[var(--app-danger)]",
  success:     "bg-[var(--app-success-light)] text-emerald-700",
  warning:     "bg-[var(--app-warning-light)] text-amber-700",
  danger:      "bg-[var(--app-danger-light)] text-[var(--app-danger)]",
  info:        "bg-[var(--app-info-light)] text-[var(--app-info)]",
  dark:        "bg-[var(--app-text-heading)] text-white",
  outline:     "border border-[var(--app-border)] text-[var(--app-text-body)] bg-transparent",
};

export type BadgeProps = React.HTMLAttributes<HTMLSpanElement> & {
  variant?: keyof typeof variants;
};

export function Badge({ className, variant = "default", ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap leading-5",
        variants[variant],
        className
      )}
      {...props}
    />
  );
}

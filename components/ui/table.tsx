import { cn } from "@/lib/utils";
import React from "react";

/** Wrapper com overflow-x para tabelas responsivas */
export function TableWrapper({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("overflow-x-auto", className)} {...props} />;
}

export function Table({ className, ...props }: React.HTMLAttributes<HTMLTableElement>) {
  return (
    <table
      className={cn("w-full border-collapse text-[13px] text-[var(--app-text)]", className)}
      {...props}
    />
  );
}

export function THead({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <thead
      className={cn("bg-[#f8f9fb] border-b border-[var(--app-border)] text-left", className)}
      {...props}
    />
  );
}

export function TBody({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <tbody
      className={cn(
        "divide-y divide-[var(--app-border)] [&>tr:hover]:bg-[var(--app-surface-muted)]",
        className
      )}
      {...props}
    />
  );
}

export function TR({ className, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn("transition-colors", className)} {...props} />;
}

export function TH({
  className,
  isCompact,
  ...props
}: React.ThHTMLAttributes<HTMLTableHeaderCellElement> & { isCompact?: boolean }) {
  return (
    <th
      className={cn(
        "px-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--app-text-muted)] whitespace-nowrap",
        isCompact ? "py-2" : "py-3",
        className
      )}
      {...props}
    />
  );
}

export function TD({
  className,
  isCompact,
  ...props
}: React.TdHTMLAttributes<HTMLTableDataCellElement> & { isCompact?: boolean }) {
  return (
    <td
      className={cn("px-3 align-middle text-[var(--app-text)]", isCompact ? "py-1.5" : "py-2.5", className)}
      {...props}
    />
  );
}

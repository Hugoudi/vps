import { cn } from "@/lib/utils";
import React from "react";

export type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement>;

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(({ className, children, ...props }, ref) => {
  return (
    <select
      ref={ref}
      className={cn(
        "flex h-[var(--input-height)] w-full rounded-md border border-[var(--app-border)] bg-white px-3 py-1.5",
        "text-[13px] text-[var(--app-text)] appearance-none",
        "transition-shadow duration-150",
        "focus:outline-none focus:border-[var(--app-primary)] focus:ring-1 focus:ring-[var(--app-primary)]/30",
        "disabled:bg-[var(--app-surface-muted)] disabled:cursor-not-allowed disabled:opacity-70",
        className
      )}
      {...props}
    >
      {children}
    </select>
  );
});
Select.displayName = "Select";

import { cn } from "@/lib/utils";
import React from "react";

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(({ className, ...props }, ref) => {
  return (
    <input
      ref={ref}
      className={cn(
        "flex h-[var(--input-height)] w-full rounded-md border border-[var(--app-border)] bg-white px-3 py-1.5",
        "text-[13px] text-[var(--app-text)] placeholder:text-[var(--app-text-muted)]",
        "transition-shadow duration-150",
        "focus:outline-none focus:border-[var(--app-primary)] focus:ring-1 focus:ring-[var(--app-primary)]/30",
        "disabled:bg-[var(--app-surface-muted)] disabled:cursor-not-allowed disabled:opacity-70",
        className
      )}
      {...props}
    />
  );
});
Input.displayName = "Input";

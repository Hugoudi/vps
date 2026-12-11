import { cn } from "@/lib/utils";
import React from "react";

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(({ className, ...props }, ref) => {
  return (
    <textarea
      ref={ref}
      className={cn(
        "w-full rounded-md border border-[var(--app-border)] bg-white px-3 py-2",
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
Textarea.displayName = "Textarea";

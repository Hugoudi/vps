import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import React from "react";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 rounded-md text-sm font-medium transition-all duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ring)] disabled:pointer-events-none disabled:opacity-55 select-none",
  {
    variants: {
      variant: {
        default:     "bg-[var(--app-primary)] text-white shadow-sm hover:bg-[var(--app-primary-hover)] active:scale-[0.98]",
        outline:     "border border-[var(--app-border)] bg-white text-[var(--app-text)] hover:bg-[var(--app-surface-muted)] hover:border-[var(--app-primary)]/40",
        ghost:       "text-[var(--app-text-muted)] hover:bg-[var(--app-surface-muted)] hover:text-[var(--app-text)]",
        secondary:   "bg-[var(--app-surface-muted)] text-[var(--app-text)] border border-[var(--app-border)] hover:bg-[var(--muted)]",
        destructive: "bg-[var(--app-danger)] text-white shadow-sm hover:bg-red-600 active:scale-[0.98]",
        success:     "bg-[var(--app-success)] text-white shadow-sm hover:bg-emerald-500 active:scale-[0.98]",
        link:        "text-[var(--app-primary)] underline-offset-4 hover:underline p-0 h-auto",
      },
      size: {
        default: "h-[34px] px-4 py-1.5",
        sm:      "h-[30px] px-3 py-1 text-xs",
        lg:      "h-[40px] px-5 py-2 text-sm",
        icon:    "h-[34px] w-[34px] p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  };

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

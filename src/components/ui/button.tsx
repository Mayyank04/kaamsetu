import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-sm text-sm font-semibold tracking-wide transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 select-none active:scale-[0.99]",
  {
    variants: {
      variant: {
        // Primary Institutional Button: Deep Forest Green with Warm Ivory text
        default:
          "bg-forest text-ivory shadow-sovereign-sm hover:bg-forest-500 border border-forest-700/40 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary/90 dark:border-primary/40",
        // Secondary Endorsement Button: Warm Sand tint
        secondary:
          "bg-sand/30 text-forest-700 border border-forest/20 hover:bg-sand/45 dark:bg-sand/15 dark:text-sand-200 dark:border-sand/30 dark:hover:bg-sand/25",
        // Sovereign Sand Accent Button
        sand:
          "bg-sand text-forest-900 font-bold border border-sand-600/40 hover:bg-sand-400 shadow-sovereign-sm",
        // Outline Button: 1px calibrated border
        outline:
          "border border-border-strong bg-card text-foreground hover:bg-surface-subtle hover:text-brand-ink hover:border-brand-ink/40",
        // Ghost Button
        ghost:
          "text-foreground hover:bg-surface-subtle hover:text-brand-ink",
        // Terracotta Accent Button
        terracotta:
          "bg-terracotta text-white hover:bg-terracotta-light border border-terracotta-dark/30 shadow-sovereign-sm",
        // Destructive
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90 shadow-sovereign-sm",
        // Link
        link:
          "text-brand-ink underline-offset-4 hover:underline p-0 h-auto min-h-0 font-medium",
      },
      size: {
        default: "min-h-[44px] px-5 py-2.5",
        sm: "min-h-[40px] sm:min-h-[36px] rounded-sm px-3.5 text-xs",
        lg: "min-h-[48px] rounded-sm px-7 text-base",
        icon: "h-11 w-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };

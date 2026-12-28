import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-sm px-2.5 py-0.5 text-xs font-semibold tracking-wider transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background select-none uppercase",
  {
    variants: {
      variant: {
        // Institutional Deep Forest Badge
        default:
          "border border-forest/30 bg-forest text-ivory dark:border-primary/40 dark:bg-primary dark:text-primary-foreground",
        // Verified / Success Status Badge
        verified:
          "border border-status-success/30 bg-status-success-bg text-status-success font-bold",
        // Warm Sand Badge
        sand:
          "border border-sand-600/35 bg-sand/30 text-sand-800 dark:bg-sand/15 dark:text-sand-200 dark:border-sand/35 font-bold",
        // Sovereign Prestige Badge
        sovereign:
          "border border-sand-500/50 bg-forest text-sand font-bold",
        // Provisional / Warning Status
        provisional:
          "border border-status-warning/30 bg-status-warning-bg text-status-warning font-semibold",
        // Informational Status
        info:
          "border border-status-info/25 bg-status-info-bg text-status-info font-semibold",
        // Subtle Hairline Outline
        outline:
          "border border-border-strong bg-transparent text-muted-foreground",
        // Destructive / Revoked
        destructive:
          "border border-destructive/35 bg-destructive/10 text-destructive font-semibold",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };

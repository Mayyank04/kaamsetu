"use client";

import * as React from "react";
import { AlertTriangle, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface ErrorStateProps extends React.HTMLAttributes<HTMLDivElement> {
  title?: string;
  description: string;
  errorCode?: string;
  onRetry?: () => void;
  retryLabel?: string;
  secondaryAction?: React.ReactNode;
  compact?: boolean;
}

/**
 * Reusable accessible error state (`role="alert"`).
 * States the problem in plain language and provides a direct recovery path.
 */
export function ErrorState({
  title = "We could not load this section",
  description,
  errorCode,
  onRetry,
  retryLabel = "Try again",
  secondaryAction,
  compact = false,
  className,
  ...props
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        "rounded-md border border-destructive/35 bg-card text-foreground",
        compact ? "p-4 sm:p-5" : "p-6 sm:p-8",
        className
      )}
      {...props}
    >
      <div className="flex flex-col sm:flex-row items-start gap-4">
        <div
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm border border-destructive/30 bg-destructive/10 text-destructive"
          aria-hidden="true"
        >
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div className="flex-1 space-y-2 min-w-0">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-foreground leading-snug">
              {title}
            </h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {description}
            </p>
          </div>
          {errorCode && (
            <p className="text-xs font-mono text-muted-foreground tabular-nums">
              Reference: {errorCode}
            </p>
          )}
          {(onRetry || secondaryAction) && (
            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              {onRetry && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={onRetry}
                  className="min-h-[44px]"
                >
                  <RotateCw className="mr-2 h-4 w-4" aria-hidden="true" />
                  {retryLabel}
                </Button>
              )}
              {secondaryAction}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

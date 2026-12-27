"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import { Sun, Moon, Monitor, Check } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const THEME_OPTIONS = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

export interface ThemeToggleProps {
  variant?: "menu" | "segmented";
  className?: string;
}

/**
 * Persistent Light / Dark / System theme selector.
 * Renders a stable placeholder icon prior to mount to eliminate hydration mismatch.
 */
export function ThemeToggle({ variant = "menu", className }: ThemeToggleProps) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  const activeTheme = mounted ? theme ?? "system" : "system";
  const effectiveTheme = mounted ? resolvedTheme ?? "light" : "light";

  if (variant === "segmented") {
    return (
      <div
        role="radiogroup"
        aria-label="Color theme"
        className={cn(
          "inline-grid grid-cols-3 rounded-sm border border-border bg-surface-subtle p-1 gap-1",
          className
        )}
      >
        {THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
          const isSelected = activeTheme === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => setTheme(value)}
              className={cn(
                "min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xs px-3 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                isSelected
                  ? "bg-card text-brand-ink border border-border shadow-sovereign-sm"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              )}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  const ActiveIcon = !mounted
    ? Sun
    : activeTheme === "system"
      ? Monitor
      : effectiveTheme === "dark"
        ? Moon
        : Sun;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-sm border border-border bg-card text-brand-ink hover:bg-surface-subtle transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            className
          )}
          aria-label={`Color theme: ${activeTheme}. Activate to change theme.`}
          title={`Theme: ${activeTheme}`}
        >
          <ActiveIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44 p-1.5">
        <DropdownMenuLabel className="text-xs font-bold text-muted-foreground px-2 py-1">
          Appearance
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
          const isSelected = activeTheme === value;
          return (
            <DropdownMenuItem
              key={value}
              onClick={() => setTheme(value)}
              className={cn(
                "min-h-[40px] flex items-center justify-between gap-2 text-xs font-medium",
                isSelected && "bg-surface-subtle text-brand-ink font-semibold"
              )}
            >
              <span className="inline-flex items-center gap-2">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </span>
              {isSelected && <Check className="h-3.5 w-3.5 text-brand-ink shrink-0" aria-hidden="true" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

"use client";

import * as React from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";

export const KAAMSETU_THEME_STORAGE_KEY = "kaamsetu-theme";

export interface ThemeProviderProps {
  children: React.ReactNode;
  nonce?: string;
}

/**
 * Persistent Light / Dark / System theme provider backed by next-themes.
 * Forwards the per-request CSP nonce so the pre-hydration anti-flicker script
 * executes cleanly under strict Content-Security-Policy without 'unsafe-inline'.
 */
export function ThemeProvider({ children, nonce }: ThemeProviderProps) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      enableColorScheme
      disableTransitionOnChange
      storageKey={KAAMSETU_THEME_STORAGE_KEY}
      nonce={nonce}
    >
      {children}
    </NextThemesProvider>
  );
}

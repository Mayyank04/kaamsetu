"use client";

import * as React from "react";
import { ShieldAlert, RefreshCw } from "lucide-react";

export default function RootGlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen flex items-center justify-center bg-[#F7F5F0] dark:bg-[#0D1714] text-[#171D1A] dark:text-[#F4F1EA] font-sans p-4">
        <div
          role="alert"
          className="w-full max-w-md rounded-md border border-[#153E35]/20 dark:border-[#88CEBC]/25 bg-white dark:bg-[#13221D] p-8 shadow-md text-center space-y-5"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-sm bg-[#991B1B]/10 text-[#991B1B] dark:text-[#F87171]">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-[#153E35] dark:text-[#88CEBC]">
              KAAMSETU could not finish loading
            </h1>
            <p className="text-sm text-[#414846] dark:text-[#B1C2BC] leading-relaxed">
              An unexpected error interrupted this page. Your saved data is safe. Reload to continue.
            </p>
            {error.digest && (
              <p className="text-xs font-mono text-[#616B68] dark:text-[#93A7A0]">
                Reference: {error.digest}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex min-h-[44px] items-center justify-center rounded-sm bg-[#153E35] text-[#F7F5F0] px-5 py-2.5 text-sm font-semibold hover:bg-[#1A4B40] transition-colors cursor-pointer"
          >
            <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
            Reload Page
          </button>
        </div>
      </body>
    </html>
  );
}
